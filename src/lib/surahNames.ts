import type { Language } from "./types";

// Kemenag RI standard Indonesian Surah names (1..114)
const SURAH_NAMES_ID: Record<number, string> = {
  1: "Al-Fatihah", 2: "Al-Baqarah", 3: "Ali 'Imran", 4: "An-Nisa'", 5: "Al-Ma'idah",
  6: "Al-An'am", 7: "Al-A'raf", 8: "Al-Anfal", 9: "At-Taubah", 10: "Yunus",
  11: "Hud", 12: "Yusuf", 13: "Ar-Ra'd", 14: "Ibrahim", 15: "Al-Hijr",
  16: "An-Nahl", 17: "Al-Isra'", 18: "Al-Kahf", 19: "Maryam", 20: "Taha",
  21: "Al-Anbiya'", 22: "Al-Hajj", 23: "Al-Mu'minun", 24: "An-Nur", 25: "Al-Furqan",
  26: "Asy-Syu'ara'", 27: "An-Naml", 28: "Al-Qasas", 29: "Al-'Ankabut", 30: "Ar-Rum",
  31: "Luqman", 32: "As-Sajdah", 33: "Al-Ahzab", 34: "Saba'", 35: "Fatir",
  36: "Yasin", 37: "As-Saffat", 38: "Sad", 39: "Az-Zumar", 40: "Ghafir",
  41: "Fussilat", 42: "Asy-Syura", 43: "Az-Zukhruf", 44: "Ad-Dukhan", 45: "Al-Jasiyah",
  46: "Al-Ahqaf", 47: "Muhammad", 48: "Al-Fath", 49: "Al-Hujurat", 50: "Qaf",
  51: "Az-Zariyat", 52: "At-Tur", 53: "An-Najm", 54: "Al-Qamar", 55: "Ar-Rahman",
  56: "Al-Waqi'ah", 57: "Al-Hadid", 58: "Al-Mujadalah", 59: "Al-Hasyr", 60: "Al-Mumtahanah",
  61: "As-Saff", 62: "Al-Jumu'ah", 63: "Al-Munafiqun", 64: "At-Taghabun", 65: "At-Talaq",
  66: "At-Tahrim", 67: "Al-Mulk", 68: "Al-Qalam", 69: "Al-Haqqah", 70: "Al-Ma'arij",
  71: "Nuh", 72: "Al-Jinn", 73: "Al-Muzzammil", 74: "Al-Muddassir", 75: "Al-Qiyamah",
  76: "Al-Insan", 77: "Al-Mursalat", 78: "An-Naba'", 79: "An-Nazi'at", 80: "'Abasa",
  81: "At-Takwir", 82: "Al-Infitar", 83: "Al-Mutaffifin", 84: "Al-Insyiqaq", 85: "Al-Buruj",
  86: "At-Tariq", 87: "Al-A'la", 88: "Al-Ghasyiyah", 89: "Al-Fajr", 90: "Al-Balad",
  91: "Asy-Syams", 92: "Al-Lail", 93: "Ad-Duha", 94: "Al-Insyirah", 95: "At-Tin",
  96: "Al-'Alaq", 97: "Al-Qadr", 98: "Al-Bayyinah", 99: "Az-Zalzalah", 100: "Al-'Adiyat",
  101: "Al-Qari'ah", 102: "At-Takasur", 103: "Al-'Asr", 104: "Al-Humazah", 105: "Al-Fil",
  106: "Quraisy", 107: "Al-Ma'un", 108: "Al-Kausar", 109: "Al-Kafirun", 110: "An-Nasr",
  111: "Al-Lahab", 112: "Al-Ikhlas", 113: "Al-Falaq", 114: "An-Nas",
};

// Standard Bengali Islamic Surah names (1..114)
const SURAH_NAMES_BN: Record<number, string> = {
  1: "আল-ফাতিহা", 2: "আল-বাকারা", 3: "আলে-ইমরান", 4: "আন-নিসা", 5: "আল-মায়িদাহ",
  6: "আল-আনআম", 7: "আল-আরাফ", 8: "আল-আনফাল", 9: "আত-তাওবাহ", 10: "ইউনুস",
  11: "হুদ", 12: "ইউসুফ", 13: "আর-রাদ", 14: "ইবরাহিম", 15: "আল-হিজর",
  16: "আন-নাহল", 17: "আল-ইসরা", 18: "আল-কাহফ", 19: "মারইয়াম", 20: "ত্বোহা",
  21: "আল-আম্বিয়া", 22: "আল-হাজ্জ", 23: "আল-মুমিনুন", 24: "আন-নূর", 25: "আল-ফুরকান",
  26: "আশ-শুআরা", 27: "আন-নামল", 28: "আল-কাসাস", 29: "আল-আনকাবুত", 30: "আর-রূম",
  31: "লুকমান", 32: "আস-সাজদাহ", 33: "আল-আহযাব", 34: "সাবা", 35: "ফাতির",
  36: "ইয়াসিন", 37: "আস-সাফফাত", 38: "সোয়াদ", 39: "আয-যুমার", 40: "গাফির",
  41: "ফুসসিলাত", 42: "আশ-শূরা", 43: "আয-যুখরুফ", 44: "আদ-দুখান", 45: "আল-জাসিয়াহ",
  46: "আল-আহকাফ", 47: "মুহাম্মাদ", 48: "আল-ফাতহ", 49: "আল-হুজুরাত", 50: "ক্বফ",
  51: "আয-যারিয়াত", 52: "আত-তূর", 53: "আন-নাজম", 54: "আল-কামার", 55: "আর-রাহমান",
  56: "আল-ওয়াকিয়াহ", 57: "আল-হাদিদ", 58: "আল-মুজাদালাহ", 59: "আল-হাশর", 60: "আল-মুমতাহিনাহ",
  61: "আস-সাফ", 62: "আল-জুমুআহ", 63: "আল-মুনাফিকুন", 64: "আত-তাগাবুন", 65: "আত-তালাক",
  66: "আত-তাহরিম", 67: "আল-মুলক", 68: "আল-কলাম", 69: "আল-হাক্কাহ", 70: "আল-মাআরিজ",
  71: "নূহ", 72: "আল-জিন", 73: "আল-মুযযাম্মিল", 74: "আল-মুদ্দাসসির", 75: "আল-কিয়ামাহ",
  76: "আল-ইনসান", 77: "আল-মুরসালাত", 78: "আন-নাবা", 79: "আন-নাযিয়াত", 80: "আবাসা",
  81: "আত-তাকভীর", 82: "আল-ইনফিতার", 83: "আল-মুতাফফিফিন", 84: "আল-ইনশিকাক", 85: "আল-বুরুজ",
  86: "আত-তারিক", 87: "আল-আলা", 88: "আল-গাশিয়াহ", 89: "আল-ফজর", 90: "আল-বালাদ",
  91: "আশ-শামস", 92: "আল-লাইল", 93: "আদ-দুহা", 94: "আল-ইনশিরাহ", 95: "আত-তীন",
  96: "আল-আলাক", 97: "আল-কদর", 98: "আল-বাইয়্যিনাহ", 99: "আয-যালযালাহ", 100: "আল-আদিয়াত",
  101: "আল-কারিয়াহ", 102: "আত-তাকাসুর", 103: "আল-আসর", 104: "আল-হুমাযাহ", 105: "আল-ফীল",
  106: "কুরাইশ", 107: "আল-মাউন", 108: "আল-কাউসার", 109: "আল-কাফিরুন", 110: "আন-নাসর",
  111: "আল-লাহাব", 112: "আল-ইখলাস", 113: "আল-ফালক", 114: "আন-নাস",
};

const BENGALI_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

export function getLocalizedSurahName(
  surahNumber: number,
  lang: Language,
  fallbackEn: string,
  fallbackAr: string
): string
{
  if (lang === "ar")
    return fallbackAr || fallbackEn;
  if (lang === "id")
    return SURAH_NAMES_ID[surahNumber] || fallbackEn;
  if (lang === "bn")
    return SURAH_NAMES_BN[surahNumber] || fallbackEn;
  return fallbackEn;
}

export function formatLocalizedDigits(value: string | number, lang: Language): string
{
  const str = String(value);
  if (lang !== "bn")
    return str;
  return str.replace(/[0-9]/g, (d) => BENGALI_DIGITS[Number(d)]);
}
