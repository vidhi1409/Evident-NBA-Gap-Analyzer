/**
 * Centralised internationalisation. English is the default language.
 * Official NBA terminology, criterion codes and uploaded document contents stay in English;
 * localised short explanations are provided where helpful.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken } from './api';

export type Language = 'en' | 'hi' | 'mr';

export const LANGUAGES: { code: Language; label: string; native: string; hint: string }[] = [
  { code: 'en', label: 'English', native: 'English', hint: 'Default' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी', hint: 'हिन्दी में देखें' },
  { code: 'mr', label: 'Marathi', native: 'मराठी', hint: 'मराठीत पहा' },
];

const STORAGE_KEY = 'evident-language';

type Dict = Record<string, string>;

const EN: Dict = {};

const HI: Dict = {
  // Navigation groups
  Workspace: 'कार्यक्षेत्र',
  'Evidence management': 'प्रमाण प्रबंधन',
  'Accreditation intelligence': 'प्रत्यायन बुद्धिमत्ता',
  'Progress & reporting': 'प्रगति और रिपोर्टिंग',
  'Administration': 'प्रशासन',
  // Navigation
  Overview: 'अवलोकन',
  'Department overview': 'विभाग अवलोकन',
  Notifications: 'सूचनाएँ',
  'Evidence library': 'प्रमाण पुस्तकालय',
  'Upload evidence': 'प्रमाण अपलोड करें',
  'Processing queue': 'प्रसंस्करण कतार',
  'Classification review': 'वर्गीकरण समीक्षा',
  'Duplicate & version conflicts': 'डुप्लिकेट और संस्करण विरोध',
  'Gap analysis': 'अंतर विश्लेषण',
  'NBA criteria': 'NBA मानदंड',
  'Attainment validator': 'प्राप्ति सत्यापन',
  'AI recommendations': 'AI सुझाव',
  'Score simulator': 'स्कोर सिम्युलेटर',
  'Preparation progress': 'तैयारी की प्रगति',
  'Milestone comparisons': 'पड़ाव तुलना',
  'Reports & exports': 'रिपोर्ट और निर्यात',
  'SAR draft assistant': 'SAR मसौदा सहायक',
  'Mock expert visit': 'मॉक विशेषज्ञ भेंट',
  'User management': 'उपयोगकर्ता प्रबंधन',
  'Department management': 'विभाग प्रबंधन',
  'Audit trail': 'ऑडिट ट्रेल',
  'Accreditation framework': 'प्रत्यायन फ्रेमवर्क',
  'Application settings': 'एप्लिकेशन सेटिंग्स',
  'Design system': 'डिज़ाइन सिस्टम',
  // New modules
  'Tasks & assignments': 'कार्य और असाइनमेंट',
  'Reminders & deadlines': 'रिमाइंडर और समय-सीमा',
  'Backup & recovery': 'बैकअप और रिकवरी',
  'ERP integration': 'ERP एकीकरण',
  'Help & support': 'सहायता और समर्थन',
  // Shell / common
  'Sign out': 'साइन आउट',
  'Open notifications': 'सूचनाएँ खोलें',
  'Open reports': 'रिपोर्ट खोलें',
  'Back to overview': 'अवलोकन पर वापस जाएँ',
  'Search anything…': 'कुछ भी खोजें…',
  Language: 'भाषा',
  'Choose language': 'भाषा चुनें',
  'Current session': 'वर्तमान सत्र',
  Overview_: 'अवलोकन',
  'Readiness improved': 'तैयारी में सुधार',
  'Internal readiness workspace. Demo data only. Not an official NBA tool.': 'आंतरिक तैयारी कार्यक्षेत्र। केवल डेमो डेटा। यह आधिकारिक NBA उपकरण नहीं है।',
  'Signed in': 'साइन इन हो गया',
  'Session expired': 'सत्र समाप्त हो गया',
  // Shared statuses
  Verified: 'सत्यापित',
  'Needs review': 'समीक्षा आवश्यक',
  Processing: 'प्रसंस्करण में',
  Rejected: 'अस्वीकृत',
  Archived: 'संग्रहीत',
  Failed: 'विफल',
  Open: 'खुला',
  'In progress': 'प्रगति पर',
  Resolved: 'समाधान हुआ',
  Critical: 'अत्यंत महत्वपूर्ण',
  High: 'उच्च',
  Medium: 'मध्यम',
  Low: 'निम्न',
  // Task statuses
  Pending: 'लंबित',
  Assigned: 'सौंपा गया',
  Submitted: 'समीक्षा हेतु प्रस्तुत',
  'Changes required': 'बदलाव आवश्यक',
  Completed: 'पूर्ण',
  // Common actions
  Save: 'सहेजें',
  Cancel: 'रद्द करें',
  Close: 'बंद करें',
  Submit: 'प्रस्तुत करें',
  Retry: 'पुनः प्रयास',
  Remove: 'हटाएँ',
  Refresh: 'रिफ्रेश करें',
  Loading: 'लोड हो रहा है',
  'Sign in': 'साइन इन',
  Password: 'पासवर्ड',
  Email: 'ईमेल',
};

const MR: Dict = {
  Workspace: 'कार्यक्षेत्र',
  'Evidence management': 'पुरावा व्यवस्थापन',
  'Accreditation intelligence': 'प्रत्यायन बुद्धिमत्ता',
  'Progress & reporting': 'प्रगती आणि अहवाल',
  'Administration': 'प्रशासन',
  Overview: 'आढावा',
  'Department overview': 'विभाग आढावा',
  Notifications: 'सूचना',
  'Evidence library': 'पुरावा ग्रंथालय',
  'Upload evidence': 'पुरावा अपलोड करा',
  'Processing queue': 'प्रक्रिया रांग',
  'Classification review': 'वर्गीकरण पुनरावलोकन',
  'Duplicate & version conflicts': 'डुप्लिकेट आणि आवृत्ती विसंगती',
  'Gap analysis': 'अंतर विश्लेषण',
  'NBA criteria': 'NBA निकष',
  'Attainment validator': 'प्राप्ती पडताळणी',
  'AI recommendations': 'AI शिफारसी',
  'Score simulator': 'गुण सिम्युलेटर',
  'Preparation progress': 'तयारीची प्रगती',
  'Milestone comparisons': 'टप्पे तुलना',
  'Reports & exports': 'अहवाल आणि निर्यात',
  'SAR draft assistant': 'SAR मसुदा सहायक',
  'Mock expert visit': 'नमुना तज्ज्ञ भेट',
  'User management': 'वापरकर्ता व्यवस्थापन',
  'Department management': 'विभाग व्यवस्थापन',
  'Audit trail': 'ऑडिट नोंद',
  'Accreditation framework': 'प्रत्यायन फ्रेमवर्क',
  'Application settings': 'अॅप्लिकेशन सेटिंग्ज',
  'Design system': 'डिझाइन सिस्टम',
  'Tasks & assignments': 'कार्ये आणि नियुक्त्या',
  'Reminders & deadlines': 'स्मरणपत्रे आणि मुदत',
  'Backup & recovery': 'बॅकअप आणि पुनर्प्राप्ती',
  'ERP integration': 'ERP एकत्रीकरण',
  'Help & support': 'मदत आणि सहाय्य',
  'Sign out': 'साइन आउट',
  'Open notifications': 'सूचना उघडा',
  'Open reports': 'अहवाल उघडा',
  'Back to overview': 'आढाव्यावर परत जा',
  'Search anything…': 'काहीही शोधा…',
  Language: 'भाषा',
  'Choose language': 'भाषा निवडा',
  'Current session': 'सध्याचे सत्र',
  'Readiness improved': 'तयारीत सुधारणा',
  'Internal readiness workspace. Demo data only. Not an official NBA tool.': 'अंतर्गत तयारी कार्यक्षेत्र. फक्त डेमो डेटा. हे अधिकृत NBA साधन नाही.',
  'Signed in': 'साइन इन झाले',
  'Session expired': 'सत्र संपले',
  Verified: 'पडताळलेले',
  'Needs review': 'पुनरावलोकन आवश्यक',
  Processing: 'प्रक्रियेत',
  Rejected: 'नाकारले',
  Archived: 'संग्रहित',
  Failed: 'अयशस्वी',
  Open: 'खुले',
  'In progress': 'प्रगतीपथावर',
  Resolved: 'निराकरण झाले',
  Critical: 'अत्यंत महत्त्वाचे',
  High: 'उच्च',
  Medium: 'मध्यम',
  Low: 'कमी',
  Pending: 'प्रलंबित',
  Assigned: 'सोपवले',
  Submitted: 'पुनरावलोकनासाठी सादर',
  'Changes required': 'बदल आवश्यक',
  Completed: 'पूर्ण',
  Save: 'जतन करा',
  Cancel: 'रद्द करा',
  Close: 'बंद करा',
  Submit: 'सादर करा',
  Retry: 'पुन्हा प्रयत्न',
  Remove: 'काढा',
  Refresh: 'रिफ्रेश',
  Loading: 'लोड होत आहे',
  'Sign in': 'साइन इन',
  Password: 'पासवर्ड',
  Email: 'ईमेल',
};

const DICTS: Record<Language, Dict> = { en: EN, hi: HI, mr: MR };

interface I18nValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as Language | null;
      if (saved && ['en', 'hi', 'mr'].includes(saved)) return saved;
    } catch {
      /* ignore */
    }
    return 'en';
  });

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    if (getToken()) {
      api('/api/auth/language', { method: 'POST', body: { language: next } }).catch(() => undefined);
    }
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      let out = DICTS[lang][key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
      }
      return out;
    },
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) return { lang: 'en', setLang: () => undefined, t: (k) => k };
  return ctx;
}
