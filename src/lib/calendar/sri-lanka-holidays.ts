import type { HolidayCategory, PublicHoliday } from "@/types/database";

export const SUPPORTED_OFFICIAL_HOLIDAY_YEARS = [2025, 2026, 2027] as const;
export type SupportedOfficialHolidayYear = (typeof SUPPORTED_OFFICIAL_HOLIDAY_YEARS)[number];

export const VALID_HOLIDAY_CATEGORIES: readonly HolidayCategory[] = [
  "poya",
  "public",
  "bank",
  "mercantile",
  "special",
] as const;

export interface OfficialSriLankaHolidaySeed {
  holiday_date: string;
  year: number;
  name_en: string;
  name_si: string;
  name_ta: string;
  category: HolidayCategory;
  is_poya: boolean;
  is_enabled: boolean;
  source: "official_sl_gazette";
  notes: string;
}

export interface ValidatedHolidayInput {
  holiday_date: string;
  year: number;
  name_en: string;
  name_si: string | null;
  name_ta: string | null;
  category: HolidayCategory;
  is_poya: boolean;
  is_enabled: boolean;
  source: string;
  notes: string | null;
}

const BUILTIN_TIMESTAMP = "2025-01-01T00:00:00.000Z";

function slugifyHolidayName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function makeHolidayLookupKey(holidayDate: string, nameEn: string): string {
  return `${holidayDate.trim()}::${nameEn.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

export function isValidIsoCalendarDate(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Curated official Sri Lankan Public, Bank, Mercantile, and Full Moon Poya holidays
 * covering 2025, 2026, and 2027 (Ministry of Public Administration, Home Affairs,
 * Provincial Councils & Local Government Gazette Extraordinary notifications &
 * Department of Official Languages trilingual nomenclature).
 */
export const OFFICIAL_SRI_LANKA_HOLIDAYS: readonly OfficialSriLankaHolidaySeed[] = [
  // ==========================================================================
  // 2025 (Gazette Extraordinary No. 2395/33)
  // ==========================================================================
  {
    holiday_date: "2025-01-13",
    year: 2025,
    name_en: "Duruthu Full Moon Poya Day",
    name_si: "දුරුතු පුර පසළොස්වක පොහොය දිනය",
    name_ta: "துருத்து பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-01-14",
    year: 2025,
    name_en: "Tamil Thai Pongal Day",
    name_si: "දෙමළ තෛපොංගල් දිනය",
    name_ta: "தமிழ் தைப்பொங்கல் தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-02-04",
    year: 2025,
    name_en: "Independence Day",
    name_si: "නිදහස් සමරු දිනය",
    name_ta: "சுதந்திர தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "National Day — Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-02-12",
    year: 2025,
    name_en: "Navam Full Moon Poya Day",
    name_si: "නවම් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "நவம் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-02-26",
    year: 2025,
    name_en: "Mahasivarathri Day",
    name_si: "මහ සිවරාත්‍රී දිනය",
    name_ta: "மகா சிவராத்திரி தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2025-03-13",
    year: 2025,
    name_en: "Medin Full Moon Poya Day",
    name_si: "මැදින් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "மெதின் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-03-31",
    year: 2025,
    name_en: "Id-Ul-Fitr (Ramazan Festival Day)",
    name_si: "ඊදුල් ෆිත්ර් (රාමසාන් උත්සව දිනය)",
    name_ta: "ஈதுல் பித்ர் (றமழான் பெருநாள் தினம்)",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2025-04-12",
    year: 2025,
    name_en: "Bak Full Moon Poya Day",
    name_si: "බක් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பக் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-04-13",
    year: 2025,
    name_en: "Day Prior to Sinhala & Tamil New Year Day",
    name_si: "සිංහල හා දෙමළ අලුත් අවුරුදු දිනට පෙර දිනය",
    name_ta: "சிங்கள தமிழ் புத்தாண்டு தினத்திற்கு முன்தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-04-14",
    year: 2025,
    name_en: "Sinhala & Tamil New Year Day",
    name_si: "සිංහල හා දෙමළ අලුත් අවුරුදු දිනය",
    name_ta: "சிங்கள தமிழ் புத்தாண்டு தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-04-15",
    year: 2025,
    name_en: "Special Bank Holiday",
    name_si: "විශේෂ බැංකු නිවාඩු දිනය",
    name_ta: "விசேட வங்கி விடுமுறை தினம்",
    category: "bank",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Bank Holiday following Sinhala & Tamil New Year",
  },
  {
    holiday_date: "2025-04-18",
    year: 2025,
    name_en: "Good Friday",
    name_si: "මහ සිකුරාදා දිනය",
    name_ta: "புனித வெள்ளி தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2025-05-01",
    year: 2025,
    name_en: "May Day (International Workers' Day)",
    name_si: "ලෝක කම්කරු දිනය (මැයි දිනය)",
    name_ta: "மே தினம் (சர்வதேச தொழிலாளர் தினம்)",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-05-12",
    year: 2025,
    name_en: "Vesak Full Moon Poya Day",
    name_si: "වෙසක් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "வெசாக் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-05-13",
    year: 2025,
    name_en: "Day Following Vesak Full Moon Poya Day",
    name_si: "වෙසක් පුර පසළොස්වක පොහොය දිනට පසු දිනය",
    name_ta: "வெசாக் பூரணை போயா தினத்திற்கு மறுதினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-06-07",
    year: 2025,
    name_en: "Id-Ul-Alha (Hadji Festival Day)",
    name_si: "ඊදුල් අල්හා (හජ්ජි උත්සව දිනය)",
    name_ta: "ஈதுல் அல்ஹா (ஹஜ்ஜுப் பெருநாள் தினம்)",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2025-06-10",
    year: 2025,
    name_en: "Poson Full Moon Poya Day",
    name_si: "පොසොන් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பொசன் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-07-10",
    year: 2025,
    name_en: "Esala Full Moon Poya Day",
    name_si: "ඇසළ පුර පසළොස්වක පොහොය දිනය",
    name_ta: "எசல பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-08-08",
    year: 2025,
    name_en: "Nikini Full Moon Poya Day",
    name_si: "නිකිණි පුර පසළොස්වක පොහොය දිනය",
    name_ta: "நிகிணி பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-09-05",
    year: 2025,
    name_en: "Milad-Un-Nabi (Holy Prophet's Birthday)",
    name_si: "මිලාද්-උන්-නබි (නබි නායකතුමාගේ ජන්ම දිනය)",
    name_ta: "மிலாதுன் நபி (நபிகள் நாயகம் பிறந்த தினம்)",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2025-09-07",
    year: 2025,
    name_en: "Binara Full Moon Poya Day",
    name_si: "බිනර පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பினர பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-10-06",
    year: 2025,
    name_en: "Vap Full Moon Poya Day",
    name_si: "වප් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "வப் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-10-20",
    year: 2025,
    name_en: "Deepavali Festival Day",
    name_si: "දීපාවලී උත්සව දිනය",
    name_ta: "தீபாவளிப் பண்டிகை தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2025-11-05",
    year: 2025,
    name_en: "Il Full Moon Poya Day",
    name_si: "ඉල් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "இல் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-12-04",
    year: 2025,
    name_en: "Unduvap Full Moon Poya Day",
    name_si: "උඳුවප් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "உந்துவப் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2025-12-25",
    year: 2025,
    name_en: "Christmas Day",
    name_si: "නත්තල් උත්සව දිනය",
    name_ta: "நத்தார் பண்டிகை தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },

  // ==========================================================================
  // 2026 (Gazette Extraordinary No. 2438/22)
  // ==========================================================================
  {
    holiday_date: "2026-01-03",
    year: 2026,
    name_en: "Duruthu Full Moon Poya Day",
    name_si: "දුරුතු පුර පසළොස්වක පොහොය දිනය",
    name_ta: "துருத்து பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-01-15",
    year: 2026,
    name_en: "Tamil Thai Pongal Day",
    name_si: "දෙමළ තෛපොංගල් දිනය",
    name_ta: "தமிழ் தைப்பொங்கல் தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-02-01",
    year: 2026,
    name_en: "Navam Full Moon Poya Day",
    name_si: "නවම් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "நவம் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-02-04",
    year: 2026,
    name_en: "Independence Day",
    name_si: "නිදහස් සමරු දිනය",
    name_ta: "சுதந்திர தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "National Day — Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-02-15",
    year: 2026,
    name_en: "Mahasivarathri Day",
    name_si: "මහ සිවරාත්‍රී දිනය",
    name_ta: "மகா சிவராத்திரி தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2026-03-02",
    year: 2026,
    name_en: "Medin Full Moon Poya Day",
    name_si: "මැදින් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "மெதின் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-03-21",
    year: 2026,
    name_en: "Id-Ul-Fitr (Ramazan Festival Day)",
    name_si: "ඊදුල් ෆිත්ර් (රාමසාන් උත්සව දිනය)",
    name_ta: "ஈதுல் பித்ர் (றமழான் பெருநாள் தினம்)",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2026-04-01",
    year: 2026,
    name_en: "Bak Full Moon Poya Day",
    name_si: "බක් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பக் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-04-03",
    year: 2026,
    name_en: "Good Friday",
    name_si: "මහ සිකුරාදා දිනය",
    name_ta: "புனித வெள்ளி தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2026-04-13",
    year: 2026,
    name_en: "Day Prior to Sinhala & Tamil New Year Day",
    name_si: "සිංහල හා දෙමළ අලුත් අවුරුදු දිනට පෙර දිනය",
    name_ta: "சிங்கள தமிழ் புத்தாண்டு தினத்திற்கு முன்தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-04-14",
    year: 2026,
    name_en: "Sinhala & Tamil New Year Day",
    name_si: "සිංහල හා දෙමළ අලුත් අවුරුදු දිනය",
    name_ta: "சிங்கள தமிழ் புத்தாண்டு தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-05-01",
    year: 2026,
    name_en: "Vesak Full Moon Poya Day",
    name_si: "වෙසක් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "வெசாக் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday — Full Moon Poya Day (coincides with May Day)",
  },
  {
    holiday_date: "2026-05-01",
    year: 2026,
    name_en: "May Day (International Workers' Day)",
    name_si: "ලෝක කම්කරු දිනය (මැයි දිනය)",
    name_ta: "மே தினம் (சர்வதேச தொழிலாளர் தினம்)",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-05-02",
    year: 2026,
    name_en: "Day Following Vesak Full Moon Poya Day",
    name_si: "වෙසක් පුර පසළොස්වක පොහොය දිනට පසු දිනය",
    name_ta: "வெசாக் பூரணை போயா தினத்திற்கு மறுதினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-05-28",
    year: 2026,
    name_en: "Id-Ul-Alha (Hadji Festival Day)",
    name_si: "ඊදුල් අල්හා (හජ්ජි උත්සව දිනය)",
    name_ta: "ஈதுல் அல்ஹா (ஹஜ்ஜுப் பெருநாள் தினம்)",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2026-05-30",
    year: 2026,
    name_en: "Adhi Poson Full Moon Poya Day",
    name_si: "අධි පොසොන් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "அதி பொசன் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Adhi Full Moon Poya Day",
  },
  {
    holiday_date: "2026-06-29",
    year: 2026,
    name_en: "Poson Full Moon Poya Day",
    name_si: "පොසොන් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பொசன் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-07-29",
    year: 2026,
    name_en: "Esala Full Moon Poya Day",
    name_si: "ඇසළ පුර පසළොස්වක පොහොය දිනය",
    name_ta: "எசல பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-08-26",
    year: 2026,
    name_en: "Milad-Un-Nabi (Holy Prophet's Birthday)",
    name_si: "මිලාද්-උන්-නබි (නබි නායකතුමාගේ ජන්ම දිනය)",
    name_ta: "மிலாதுன் நபி (நபிகள் நாயகம் பிறந்த தினம்)",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2026-08-27",
    year: 2026,
    name_en: "Nikini Full Moon Poya Day",
    name_si: "නිකිණි පුර පසළොස්වක පොහොය දිනය",
    name_ta: "நிகிணி பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-09-26",
    year: 2026,
    name_en: "Binara Full Moon Poya Day",
    name_si: "බිනර පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பினர பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-10-25",
    year: 2026,
    name_en: "Vap Full Moon Poya Day",
    name_si: "වප් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "வப் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-11-08",
    year: 2026,
    name_en: "Deepavali Festival Day",
    name_si: "දීපාවලී උත්සව දිනය",
    name_ta: "தீபாவளிப் பண்டிகை தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2026-11-24",
    year: 2026,
    name_en: "Il Full Moon Poya Day",
    name_si: "ඉල් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "இல் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-12-23",
    year: 2026,
    name_en: "Unduvap Full Moon Poya Day",
    name_si: "උඳුවප් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "உந்துவப் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2026-12-25",
    year: 2026,
    name_en: "Christmas Day",
    name_si: "නත්තල් උත්සව දිනය",
    name_ta: "நத்தார் பண்டிகை தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },

  // ==========================================================================
  // 2027 (Gazette Extraordinary No. 2493/05)
  // ==========================================================================
  {
    holiday_date: "2027-01-15",
    year: 2027,
    name_en: "Tamil Thai Pongal Day",
    name_si: "දෙමළ තෛපොංගල් දිනය",
    name_ta: "தமிழ் தைப்பொங்கல் தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-01-22",
    year: 2027,
    name_en: "Duruthu Full Moon Poya Day",
    name_si: "දුරුතු පුර පසළොස්වක පොහොය දිනය",
    name_ta: "துருத்து பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-02-04",
    year: 2027,
    name_en: "Independence Day",
    name_si: "නිදහස් සමරු දිනය",
    name_ta: "சுதந்திர தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "National Day — Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-02-20",
    year: 2027,
    name_en: "Navam Full Moon Poya Day",
    name_si: "නවම් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "நவம் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-03-06",
    year: 2027,
    name_en: "Mahasivarathri Day",
    name_si: "මහ සිවරාත්‍රී දිනය",
    name_ta: "மகா சிவராத்திரி தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2027-03-10",
    year: 2027,
    name_en: "Id-Ul-Fitr (Ramazan Festival Day)",
    name_si: "ඊදුල් ෆිත්ර් (රාමසාන් උත්සව දිනය)",
    name_ta: "ஈதுல் பித்ர் (றமழான் பெருநாள் தினம்)",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2027-03-22",
    year: 2027,
    name_en: "Medin Full Moon Poya Day",
    name_si: "මැදින් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "மெதின் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-03-26",
    year: 2027,
    name_en: "Good Friday",
    name_si: "මහ සිකුරාදා දිනය",
    name_ta: "புனித வெள்ளி தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2027-04-13",
    year: 2027,
    name_en: "Day Prior to Sinhala & Tamil New Year Day",
    name_si: "සිංහල හා දෙමළ අලුත් අවුරුදු දිනට පෙර දිනය",
    name_ta: "சிங்கள தமிழ் புத்தாண்டு தினத்திற்கு முன்தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-04-14",
    year: 2027,
    name_en: "Sinhala & Tamil New Year Day",
    name_si: "සිංහල හා දෙමළ අලුත් අවුරුදු දිනය",
    name_ta: "சிங்கள தமிழ் புத்தாண்டு தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-04-20",
    year: 2027,
    name_en: "Bak Full Moon Poya Day",
    name_si: "බක් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பக் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-05-01",
    year: 2027,
    name_en: "May Day (International Workers' Day)",
    name_si: "ලෝක කම්කරු දිනය (මැයි දිනය)",
    name_ta: "மே தினம் (சர்வதேச தொழிலாளர் தினம்)",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-05-17",
    year: 2027,
    name_en: "Id-Ul-Alha (Hadji Festival Day)",
    name_si: "ඊදුල් අල්හා (හජ්ජි උත්සව දිනය)",
    name_ta: "ஈதுல் அல்ஹா (ஹஜ்ஜுப் பெருநாள் தினம்)",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2027-05-19",
    year: 2027,
    name_en: "Vesak Full Moon Poya Day",
    name_si: "වෙසක් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "வெசாக் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-05-20",
    year: 2027,
    name_en: "Day Following Vesak Full Moon Poya Day",
    name_si: "වෙසක් පුර පසළොස්වක පොහොය දිනට පසු දිනය",
    name_ta: "வெசாக் பூரணை போயா தினத்திற்கு மறுதினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-06-18",
    year: 2027,
    name_en: "Poson Full Moon Poya Day",
    name_si: "පොසොන් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பொசன் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-07-18",
    year: 2027,
    name_en: "Esala Full Moon Poya Day",
    name_si: "ඇසළ පුර පසළොස්වක පොහොය දිනය",
    name_ta: "எசல பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-08-15",
    year: 2027,
    name_en: "Milad-Un-Nabi (Holy Prophet's Birthday)",
    name_si: "මිලාද්-උන්-නබි (නබි නායකතුමාගේ ජන්ම දිනය)",
    name_ta: "மிலாதுன் நபி (நபிகள் நாயகம் பிறந்த தினம்)",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
  {
    holiday_date: "2027-08-16",
    year: 2027,
    name_en: "Nikini Full Moon Poya Day",
    name_si: "නිකිණි පුර පසළොස්වක පොහොය දිනය",
    name_ta: "நிகிணி பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-09-15",
    year: 2027,
    name_en: "Binara Full Moon Poya Day",
    name_si: "බිනර පුර පසළොස්වක පොහොය දිනය",
    name_ta: "பினர பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-10-15",
    year: 2027,
    name_en: "Vap Full Moon Poya Day",
    name_si: "වප් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "வப் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-10-28",
    year: 2027,
    name_en: "Deepavali Festival Day",
    name_si: "දීපාවලී උත්සව දිනය",
    name_ta: "தீபாவளிப் பண்டிகை தினம்",
    category: "public",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday",
  },
  {
    holiday_date: "2027-11-13",
    year: 2027,
    name_en: "Il Full Moon Poya Day",
    name_si: "ඉල් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "இல் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-12-13",
    year: 2027,
    name_en: "Unduvap Full Moon Poya Day",
    name_si: "උඳුවප් පුර පසළොස්වක පොහොය දිනය",
    name_ta: "உந்துவப் பூரணை போயா தினம்",
    category: "poya",
    is_poya: true,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public & Bank Holiday — Full Moon Poya Day",
  },
  {
    holiday_date: "2027-12-25",
    year: 2027,
    name_en: "Christmas Day",
    name_si: "නත්තල් උත්සව දිනය",
    name_ta: "நத்தார் பண்டிகை தினம்",
    category: "mercantile",
    is_poya: false,
    is_enabled: true,
    source: "official_sl_gazette",
    notes: "Public, Bank & Mercantile Holiday",
  },
] as const;

export function getBuiltInSriLankaHolidays(years?: readonly number[]): PublicHoliday[] {
  const yearSet =
    years && years.length > 0 ? new Set(years.map((y) => Math.trunc(y))) : null;

  return OFFICIAL_SRI_LANKA_HOLIDAYS.filter((item) =>
    yearSet ? yearSet.has(item.year) : true
  ).map((item) => ({
    id: `builtin:${item.holiday_date}:${slugifyHolidayName(item.name_en)}`,
    holiday_date: item.holiday_date,
    year: item.year,
    name_en: item.name_en,
    name_si: item.name_si,
    name_ta: item.name_ta,
    category: item.category,
    is_poya: item.is_poya,
    is_enabled: item.is_enabled,
    source: item.source,
    notes: item.notes,
    created_by: null,
    created_at: BUILTIN_TIMESTAMP,
    updated_at: BUILTIN_TIMESTAMP,
  }));
}

/**
 * Merges database rows from `public.public_holidays` with the built-in official
 * Sri Lankan Gazette dataset.
 * - If `dbHolidays` is empty (or pre-migration), returns built-in holidays cleanly.
 * - Any DB row matching `(holiday_date, name_en)` overrides the built-in entry,
 *   respecting admin edits and `is_enabled = false` toggles.
 */
export function mergeHolidaysWithBuiltIn(
  dbHolidays: ReadonlyArray<Partial<PublicHoliday>> | null | undefined,
  years?: readonly number[],
  options?: { onlyEnabled?: boolean }
): PublicHoliday[] {
  const yearFilter =
    years && years.length > 0 ? new Set(years.map((y) => Math.trunc(y))) : null;

  const mergedByKey = new Map<string, PublicHoliday>();

  for (const builtIn of getBuiltInSriLankaHolidays(years)) {
    mergedByKey.set(makeHolidayLookupKey(builtIn.holiday_date, builtIn.name_en), builtIn);
  }

  for (const raw of dbHolidays ?? []) {
    const holidayDate = typeof raw.holiday_date === "string" ? raw.holiday_date.trim() : "";
    const nameEn = typeof raw.name_en === "string" ? raw.name_en.trim() : "";
    if (!holidayDate || !nameEn) continue;

    const derivedYear =
      typeof raw.year === "number" && Number.isFinite(raw.year)
        ? Math.trunc(raw.year)
        : Number(holidayDate.slice(0, 4));

    if (yearFilter && !yearFilter.has(derivedYear)) continue;

    const key = makeHolidayLookupKey(holidayDate, nameEn);
    const builtInMatch = mergedByKey.get(key);

    const category: HolidayCategory =
      raw.category && (VALID_HOLIDAY_CATEGORIES as readonly string[]).includes(raw.category)
        ? raw.category
        : builtInMatch?.category ?? (raw.is_poya ? "poya" : "public");

    const isPoya =
      typeof raw.is_poya === "boolean"
        ? raw.is_poya
        : builtInMatch?.is_poya ?? category === "poya";

    const normalized: PublicHoliday = {
      id:
        typeof raw.id === "string" && raw.id.trim()
          ? raw.id.trim()
          : builtInMatch?.id ?? `builtin:${holidayDate}:${slugifyHolidayName(nameEn)}`,
      holiday_date: holidayDate,
      year: derivedYear,
      name_en: nameEn,
      name_si:
        raw.name_si !== undefined ? raw.name_si : (builtInMatch?.name_si ?? null),
      name_ta:
        raw.name_ta !== undefined ? raw.name_ta : (builtInMatch?.name_ta ?? null),
      category,
      is_poya: isPoya,
      is_enabled:
        typeof raw.is_enabled === "boolean" ? raw.is_enabled : true,
      source:
        typeof raw.source === "string" && raw.source.trim()
          ? raw.source.trim()
          : builtInMatch?.source ?? "official_sl_gazette",
      notes:
        raw.notes !== undefined ? raw.notes : (builtInMatch?.notes ?? null),
      created_by: raw.created_by ?? null,
      created_at: raw.created_at ?? BUILTIN_TIMESTAMP,
      updated_at: raw.updated_at ?? BUILTIN_TIMESTAMP,
    };

    mergedByKey.set(key, normalized);
  }

  let results = Array.from(mergedByKey.values());
  if (options?.onlyEnabled) {
    results = results.filter((h) => h.is_enabled !== false);
  }

  return results.sort((a, b) => {
    const dateCmp = a.holiday_date.localeCompare(b.holiday_date);
    if (dateCmp !== 0) return dateCmp;
    if (a.is_poya !== b.is_poya) return a.is_poya ? -1 : 1;
    return a.name_en.localeCompare(b.name_en);
  });
}

/**
 * Validates a custom yearly JSON holiday import payload.
 * Accepts either a raw array of holiday objects or `{ holidays: [...] }`.
 */
export function validateHolidayImportPayload(
  input: unknown
): { ok: true; items: ValidatedHolidayInput[] } | { ok: false; errors: string[] } {
  const rawItems: unknown =
    input &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "holidays" in input
      ? (input as { holidays?: unknown }).holidays
      : input;

  if (!Array.isArray(rawItems)) {
    return {
      ok: false,
      errors: ["Holiday import payload must be a JSON array of holiday objects."],
    };
  }

  if (rawItems.length === 0) {
    return {
      ok: false,
      errors: ["Holiday import payload cannot be empty."],
    };
  }

  if (rawItems.length > 500) {
    return {
      ok: false,
      errors: ["Holiday import payload cannot exceed 500 entries at once."],
    };
  }

  const errors: string[] = [];
  const byKey = new Map<string, ValidatedHolidayInput>();

  rawItems.forEach((entry, index) => {
    const rowLabel = `Item #${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`${rowLabel}: must be a JSON object.`);
      return;
    }

    const obj = entry as Record<string, unknown>;
    const holidayDate =
      typeof obj.holiday_date === "string" ? obj.holiday_date.trim() : "";
    if (!isValidIsoCalendarDate(holidayDate)) {
      errors.push(`${rowLabel}: holiday_date must be a valid YYYY-MM-DD calendar date.`);
      return;
    }

    const derivedYear = Number(holidayDate.slice(0, 4));
    const explicitYear =
      obj.year !== undefined && obj.year !== null ? Number(obj.year) : derivedYear;
    if (!Number.isInteger(explicitYear) || explicitYear !== derivedYear) {
      errors.push(
        `${rowLabel}: year (${String(obj.year)}) must match holiday_date year (${derivedYear}).`
      );
      return;
    }

    const nameEn = typeof obj.name_en === "string" ? obj.name_en.trim() : "";
    if (nameEn.length < 2 || nameEn.length > 160) {
      errors.push(`${rowLabel}: name_en must be between 2 and 160 characters.`);
      return;
    }

    const rawCategory =
      typeof obj.category === "string" ? obj.category.trim().toLowerCase() : undefined;
    if (
      rawCategory !== undefined &&
      !(VALID_HOLIDAY_CATEGORIES as readonly string[]).includes(rawCategory)
    ) {
      errors.push(
        `${rowLabel}: category must be one of ${VALID_HOLIDAY_CATEGORIES.join(", ")}.`
      );
      return;
    }

    const isPoya =
      typeof obj.is_poya === "boolean" ? obj.is_poya : rawCategory === "poya";
    const category: HolidayCategory =
      (rawCategory as HolidayCategory | undefined) ?? (isPoya ? "poya" : "public");

    const nameSi =
      obj.name_si === null || obj.name_si === undefined
        ? null
        : typeof obj.name_si === "string"
          ? obj.name_si.trim().slice(0, 200) || null
          : null;

    const nameTa =
      obj.name_ta === null || obj.name_ta === undefined
        ? null
        : typeof obj.name_ta === "string"
          ? obj.name_ta.trim().slice(0, 200) || null
          : null;

    const notes =
      obj.notes === null || obj.notes === undefined
        ? null
        : typeof obj.notes === "string"
          ? obj.notes.trim().slice(0, 500) || null
          : null;

    const source =
      typeof obj.source === "string" && obj.source.trim()
        ? obj.source.trim().slice(0, 80)
        : "custom_json_import";

    const isEnabled =
      typeof obj.is_enabled === "boolean" ? obj.is_enabled : true;

    const validated: ValidatedHolidayInput = {
      holiday_date: holidayDate,
      year: derivedYear,
      name_en: nameEn,
      name_si: nameSi,
      name_ta: nameTa,
      category,
      is_poya: isPoya,
      is_enabled: isEnabled,
      source,
      notes,
    };

    byKey.set(makeHolidayLookupKey(holidayDate, nameEn), validated);
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    items: Array.from(byKey.values()).sort((a, b) =>
      a.holiday_date.localeCompare(b.holiday_date)
    ),
  };
}
