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
  Foundations: 'मूल बातें',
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
  // Phase 2: scoring, rules, OCR and multilingual coverage
  'Scoring & evidence readiness': 'स्कोरिंग और प्रमाण तैयारी',
  'Provisional · not an official NBA decision': 'अनंतिम · आधिकारिक NBA निर्णय नहीं',
  'Rule-based provisional scoring from verified evidence and recorded inputs. Official accreditation decisions are never issued by Evident.': 'सत्यापित प्रमाण और दर्ज किए गए इनपुट से नियम-आधारित अनंतिम स्कोरिंग। Evident कभी आधिकारिक प्रत्यायन निर्णय जारी नहीं करता।',
  'Programme scope': 'कार्यक्रम दायरा',
  'All programmes': 'सभी कार्यक्रम',
  'Separate representations of progress': 'प्रगति के अलग-अलग रूप',
  'Evidence completeness': 'प्रमाण पूर्णता',
  'Internal readiness': 'आंतरिक तैयारी',
  'Provisional marks': 'अनंतिम अंक',
  'Validated marks': 'सत्यापित अंक',
  'Official decision': 'आधिकारिक निर्णय',
  'Official accreditation decision': 'आधिकारिक प्रत्यायन निर्णय',
  'Not issued': 'जारी नहीं',
  'not issued': 'जारी नहीं',
  Provisional: 'अनंतिम',
  'No typed rules are configured for this framework version. The demonstration baseline is shown and remains provisional.': 'इस फ्रेमवर्क संस्करण के लिए कोई टाइप्ड नियम सेट नहीं हैं। प्रदर्शन आधार दिखाया गया है और अनंतिम है।',
  'This framework version is provisional. Results are internal readiness indicators only.': 'यह फ्रेमवर्क संस्करण अनंतिम है। परिणाम केवल आंतरिक तैयारी संकेतक हैं।',
  'no score is assumed': 'कोई स्कोर नहीं माना जाता',
  'No typed scoring rules configured': 'कोई टाइप्ड स्कोरिंग नियम सेट नहीं',
  'This framework uses the demonstration baseline. An administrator can add typed rules in Accreditation framework > Criteria.': 'यह फ्रेमवर्क प्रदर्शन आधार का उपयोग करता है। प्रशासक प्रत्यायन फ्रेमवर्क > मानदंड में टाइप्ड नियम जोड़ सकते हैं।',
  'Rule marks': 'नियम अंक',
  'Criterion maximum': 'मानदंड अधिकतम',
  'duplicate evidence copy excluded': 'डुप्लिकेट प्रमाण प्रति शामिल नहीं',
  Criterion: 'मानदंड',
  criterion: 'मानदंड',
  Mode: 'मोड',
  Framework: 'फ्रेमवर्क',
  Cycle: 'चक्र',
  Validation: 'सत्यापन',
  'Missing required inputs': 'आवश्यक इनपुट गायब',
  missing: 'गायब',
  'Verified evidence': 'सत्यापित प्रमाण',
  'Record quantitative input': 'मात्रात्मक इनपुट दर्ज करें',
  'Inputs are stored per framework, cycle and programme. Missing inputs never produce a score.': 'इनपुट फ्रेमवर्क, चक्र और कार्यक्रम के अनुसार संग्रहीत होते हैं। गायब इनपुट से स्कोर नहीं बनता।',
  'This framework has no declared quantitative inputs.': 'इस फ्रेमवर्क में कोई घोषित मात्रात्मक इनपुट नहीं है।',
  Input: 'इनपुट',
  Value: 'मान',
  Unit: 'इकाई',
  'Source reference': 'स्रोत संदर्भ',
  'e.g. department register': 'उदा. विभाग रजिस्टर',
  'Save input': 'इनपुट सहेजें',
  'Record qualitative assessment': 'गुणात्मक मूल्यांकन दर्ज करें',
  'Only reviewers allowed by the qualitative rule can record a score. A rationale is required.': 'केवल गुणात्मक नियम में अनुमत समीक्षक ही स्कोर दर्ज कर सकते हैं। कारण आवश्यक है।',
  'Sub-criterion (optional)': 'उप-मानदंड (वैकल्पिक)',
  Score: 'स्कोर',
  Max: 'अधिकतम',
  Rationale: 'कारण',
  'Save assessment': 'मूल्यांकन सहेजें',
  'Gap IDs (comma-separated)': 'गैप आईडी (कॉमा से अलग)',
  'What-if scenario (hypothetical)': 'क्या-अगर परिदृश्य (काल्पनिक)',
  'Enter gap IDs to preview a hypothetical scenario. It never changes current readiness. For rule-based frameworks only verified evidence can satisfy rules.': 'काल्पनिक परिदृश्य देखने के लिए गैप आईडी दर्ज करें। यह वर्तमान तैयारी नहीं बदलता। नियम-आधारित फ्रेमवर्क में केवल सत्यापित प्रमाण नियम पूरे कर सकते हैं।',
  'What-if preview': 'क्या-अगर पूर्वावलोकन',
  marks: 'अंक',
  'How scoring works': 'स्कोरिंग कैसे काम करती है',
  'Evidence rules count verified evidence only, and byte-identical copies are counted once. Quantitative rules need recorded inputs. Qualitative rules need an authorised human assessment. Untyped frameworks keep the demonstration baseline.': 'प्रमाण नियम केवल सत्यापित प्रमाण गिनते हैं, और बाइट-समान प्रतियां एक बार गिनी जाती हैं। मात्रात्मक नियमों को दर्ज इनपुट चाहिए। गुणात्मक नियमों को अधिकृत मानव मूल्यांकन चाहिए। बिना टाइप्ड नियम वाले फ्रेमवर्क प्रदर्शन आधार रखते हैं।',
  'Preview what-if': 'क्या-अगर देखें',
};

const MR: Dict = {
  Workspace: 'कार्यक्षेत्र',
  'Evidence management': 'पुरावा व्यवस्थापन',
  'Accreditation intelligence': 'प्रत्यायन बुद्धिमत्ता',
  'Progress & reporting': 'प्रगती आणि अहवाल',
  'Administration': 'प्रशासन',
  Foundations: 'मूलभूत गोष्टी',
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
  'Scoring & evidence readiness': 'गुणांकन आणि पुरावा तयारी',
  'Provisional · not an official NBA decision': 'तात्पुरते · अधिकृत NBA निर्णय नाही',
  'Rule-based provisional scoring from verified evidence and recorded inputs. Official accreditation decisions are never issued by Evident.': 'पडताळलेला पुरावा आणि नोंदवलेल्या इनपुटवरून नियम-आधारित तात्पुरते गुणांकन. Evident कधीही अधिकृत प्रत्यायन निर्णय देत नाही.',
  'Programme scope': 'कार्यक्रम व्याप्ती',
  'All programmes': 'सर्व कार्यक्रम',
  'Separate representations of progress': 'प्रगतीचे वेगळे प्रतिनिधित्व',
  'Evidence completeness': 'पुरावा पूर्णता',
  'Internal readiness': 'अंतर्गत तयारी',
  'Provisional marks': 'तात्पुरते गुण',
  'Validated marks': 'पडताळलेले गुण',
  'Official decision': 'अधिकृत निर्णय',
  'Official accreditation decision': 'अधिकृत प्रत्यायन निर्णय',
  'Not issued': 'जारी नाही',
  'not issued': 'जारी नाही',
  Provisional: 'तात्पुरते',
  'No typed rules are configured for this framework version. The demonstration baseline is shown and remains provisional.': 'या फ्रेमवर्क आवृत्तीसाठी टाइप्ड नियम सेट नाहीत. प्रात्यक्षिक आधार दाखवला आहे आणि तो तात्पुरता आहे.',
  'This framework version is provisional. Results are internal readiness indicators only.': 'ही फ्रेमवर्क आवृत्ती तात्पुरती आहे. निकाल केवळ अंतर्गत तयारीचे निर्देशक आहेत.',
  'no score is assumed': 'कोणताही गुण गृहीत धरला जात नाही',
  'No typed scoring rules configured': 'कोणतेही टाइप्ड गुणांकन नियम सेट नाहीत',
  'This framework uses the demonstration baseline. An administrator can add typed rules in Accreditation framework > Criteria.': 'हा फ्रेमवर्क प्रात्यक्षिक आधार वापरतो. प्रशासक प्रत्यायन फ्रेमवर्क > निकष मध्ये टाइप्ड नियम जोडू शकतो.',
  'Rule marks': 'नियम गुण',
  'Criterion maximum': 'निकष कमाल',
  'duplicate evidence copy excluded': 'डुप्लिकेट पुरावा प्रत वगळली',
  Criterion: 'निकष',
  criterion: 'निकष',
  Mode: 'मोड',
  Framework: 'फ्रेमवर्क',
  Cycle: 'चक्र',
  Validation: 'पडताळणी',
  'Missing required inputs': 'आवश्यक इनपुट गहाळ',
  missing: 'गहाळ',
  'Verified evidence': 'पडताळलेला पुरावा',
  'Record quantitative input': 'संख्यात्मक इनपुट नोंदवा',
  'Inputs are stored per framework, cycle and programme. Missing inputs never produce a score.': 'इनपुट फ्रेमवर्क, चक्र आणि कार्यक्रमानुसार साठवले जातात. गहाळ इनपुटमधून गुण तयार होत नाहीत.',
  'This framework has no declared quantitative inputs.': 'या फ्रेमवर्कमध्ये घोषित संख्यात्मक इनपुट नाहीत.',
  Input: 'इनपुट',
  Value: 'मूल्य',
  Unit: 'एकक',
  'Source reference': 'स्रोत संदर्भ',
  'e.g. department register': 'उदा. विभाग नोंदवही',
  'Save input': 'इनपुट जतन करा',
  'Record qualitative assessment': 'गुणात्मक मूल्यमापन नोंदवा',
  'Only reviewers allowed by the qualitative rule can record a score. A rationale is required.': 'गुणात्मक नियमात परवानगी असलेले पुनरावलोककच गुण नोंदवू शकतात. कारण आवश्यक आहे.',
  'Sub-criterion (optional)': 'उप-निकष (ऐच्छिक)',
  Score: 'गुण',
  Max: 'कमाल',
  Rationale: 'कारण',
  'Save assessment': 'मूल्यमापन जतन करा',
  'Gap IDs (comma-separated)': 'अंतर आयडी (स्वल्पविरामाने)',
  'What-if scenario (hypothetical)': 'काय-जर परिदृश्य (काल्पनिक)',
  'Enter gap IDs to preview a hypothetical scenario. It never changes current readiness. For rule-based frameworks only verified evidence can satisfy rules.': 'काल्पनिक परिदृश्य पाहण्यासाठी अंतर आयडी टाका. ते सध्याची तयारी बदलत नाही. नियम-आधारित फ्रेमवर्कमध्ये केवळ पडताळलेला पुरावा नियम पूर्ण करू शकतो.',
  'What-if preview': 'काय-जर पूर्वावलोकन',
  marks: 'गुण',
  'How scoring works': 'गुणांकन कसे चालते',
  'Evidence rules count verified evidence only, and byte-identical copies are counted once. Quantitative rules need recorded inputs. Qualitative rules need an authorised human assessment. Untyped frameworks keep the demonstration baseline.': 'पुरावा नियम केवळ पडताळलेला पुरावा मोजतात, आणि बाइट-समान प्रती एकदाच मोजल्या जातात. संख्यात्मक नियमांना नोंदवलेले इनपुट लागतात. गुणात्मक नियमांना अधिकृत मानवी मूल्यमापन लागते. टाइप्ड नियम नसलेले फ्रेमवर्क प्रात्यक्षिक आधार ठेवतात.',
  'Preview what-if': 'काय-जर पहा',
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
