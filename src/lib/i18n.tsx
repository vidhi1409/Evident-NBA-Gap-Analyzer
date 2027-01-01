/**
 * Centralised internationalisation. English is the default language.
 * Official NBA terminology, criterion codes and uploaded document contents stay in English;
 * localised short explanations are provided where helpful.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken } from './api';
import { GENERATED_TRANSLATIONS } from './translations.generated';
import PATTERNS from './i18n-patterns.json';
import { localizeDigitsInText, normalizeDigits, setFormatLanguage } from './utils';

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
  'Calendar': 'कैलेंडर',
  'Compare': 'तुलना करें',
  'Warning': 'चेतावनी',
  'Body text': 'मुख्य पाठ',
  'Caption': 'संक्षिप्त टिप्पणी',
  'IBM Plex Sans for the workspace and Noto Sans Devanagari for Hindi and Marathi.': 'कार्यक्षेत्र के लिए IBM Plex Sans और हिंदी व मराठी के लिए Noto Sans Devanagari।',
  'Page heading': 'पृष्ठ शीर्षक',
  'Phosphor regular icons use a consistent weight and pair with clear labels.': 'Phosphor के सामान्य आइकन एक समान मोटाई और स्पष्ट लेबल के साथ उपयोग होते हैं।',
  'Readable hierarchy': 'पढ़ने में स्पष्ट क्रम',
  'Saved drafts persist in the workspace.': 'सहेजे गए मसौदे कार्यक्षेत्र में उपलब्ध रहते हैं।',
  'Section heading': 'अनुभाग शीर्षक',
  'Section label': 'अनुभाग लेबल',
  'Unsaved': 'सहेजा नहीं गया',
  'Use a clear verb for each action. Keep routine secondary actions outlined.': 'हर कार्रवाई के लिए स्पष्ट क्रिया लिखें। सामान्य द्वितीयक कार्रवाइयों को बॉर्डर वाले बटन में रखें।',
  'Use size and weight to distinguish headings, body text and captions.': 'शीर्षक, मुख्य पाठ और टिप्पणियों में अंतर के लिए आकार और मोटाई बदलें।',
  'White': 'सफ़ेद',
  'Workspace colours, typography, icons, and component examples.': 'कार्यक्षेत्र के रंग, टाइपोग्राफ़ी, आइकन और घटकों के उदाहरण।',
  'Analysis': 'विश्लेषण',
  'Tasks': 'कार्य',
  'Help': 'सहायता',
  'Browse workspace': 'कार्यक्षेत्र के पृष्ठ देखें',
  'Workspace navigation': 'कार्यक्षेत्र नेविगेशन',
  'Workspace pages': 'कार्यक्षेत्र के पृष्ठ',
  'Expand workspace navigation': 'कार्यक्षेत्र नेविगेशन विस्तृत करें',
  'Collapse workspace navigation': 'कार्यक्षेत्र नेविगेशन संक्षिप्त करें',
  'Skip to content': 'मुख्य सामग्री पर जाएँ',
  '{days} days remaining': '{days} दिन शेष',
  'Baseline {readiness}%': 'आधार स्तर {readiness}%',
  'About Evident': 'Evident के बारे में',
  'Evidence for NBA accreditation': 'NBA प्रत्यायन के लिए प्रमाण',
  'Organize your records by criterion, follow up on missing evidence, and prepare for review.': 'मानदंड के अनुसार अपने रिकॉर्ड व्यवस्थित करें, लापता प्रमाण जुटाएँ और समीक्षा की तैयारी करें।',
  'Gap detection': 'कमियों की पहचान',
  'Readiness reports': 'तैयारी रिपोर्ट',
  'Play background video': 'पृष्ठभूमि वीडियो चलाएँ',
  'Pause background video': 'पृष्ठभूमि वीडियो रोकें',
  'Welcome, {name}': 'स्वागत है, {name}',
  'Priority actions': 'प्राथमिक कार्य',
  'Hosting setup key': 'होस्टिंग सेटअप कुंजी',
  'Department access is scoped to this selection.': 'विभाग की पहुँच इस चयन तक सीमित है।',
  '40% — lower threshold for suggestions': '40% — सुझावों के लिए कम सीमा',
  'Current department readiness and institution-wide reference values.': 'विभाग की वर्तमान तैयारी और संस्थान के संदर्भ मान।',
  'Evidence change': 'प्रमाणों में बदलाव',
  'illustrative program marks': 'कार्यक्रम के अनुमानित अंक',
  'Live values from the current workspace.': 'वर्तमान कार्यक्षेत्र के ताज़ा मान।',
  'Live workspace': 'वर्तमान कार्यक्षेत्र',
  'Marks /': 'अंक /',
  'Marks change': 'अंकों में बदलाव',
  'marks est.': 'अनुमानित अंक',
  'No deadline set': 'समय-सीमा निर्धारित नहीं है',
  'No saved baseline': 'कोई आधार माप सहेजा नहीं गया है',
  'Readiness and illustrative marks across preserved snapshots.': 'सहेजे गए स्नैपशॉट में तैयारी और अनुमानित अंक।',
  'Readiness change': 'तैयारी में बदलाव',
  'Select the current workspace cycle and active framework to generate an audit pack.': 'ऑडिट पैक बनाने के लिए वर्तमान कार्यक्षेत्र चक्र और सक्रिय ढाँचा चुनें।',
  'Select a department': 'विभाग चुनें',
  'The review deadline has passed.': 'समीक्षा की समय-सीमा बीत चुकी है।',
  'Use milestone comparisons to review department-specific history.': 'विभाग का इतिहास देखने के लिए पड़ावों की तुलना करें।',
  // Navigation groups
  Workspace: 'कार्यक्षेत्र',
  'Evidence management': 'प्रमाण प्रबंधन',
  'Accreditation intelligence': 'प्रत्यायन बुद्धिमत्ता',
  'Progress & reporting': 'प्रगति और रिपोर्टिंग',
  'Progress & reports': 'प्रगति और रिपोर्ट',
  'Accreditation analysis': 'प्रत्यायन विश्लेषण',
  'Tasks & reminders': 'कार्य और रिमाइंडर',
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
  'Assignment & deadline': 'असाइनमेंट और समय-सीमा',
  'Save changes': 'बदल सहेजें',
  Task: 'कार्य',
  'Task details': 'कार्य विवरण',
  'Task assignment updated.': 'कार्य असाइनमेंट अपडेट हो गया।',
  'Vision & PEOs': 'दृष्टि और PEO',
  'Curriculum & T-L': 'पाठ्यक्रम और शिक्षण-अधिगम',
  'COs & POs': 'CO और PO',
  'Student Performance': 'विद्यार्थी प्रदर्शन',
  Faculty: 'शिक्षक',
  Facilities: 'सुविधाएँ',
  'Continuous Improvement': 'निरंतर सुधार',
  'Student Support': 'विद्यार्थी सहायता',
  Governance: 'शासन व्यवस्था',
  'Vision, Mission and Program Educational Objectives': 'दृष्टि, मिशन और कार्यक्रम शैक्षिक उद्देश्य',
  'Program Curriculum and Teaching–Learning Processes': 'कार्यक्रम पाठ्यक्रम और शिक्षण–अधिगम प्रक्रियाएँ',
  'Course Outcomes and Program Outcomes': 'पाठ्यक्रम परिणाम और कार्यक्रम परिणाम',
  "Students' Performance": 'विद्यार्थी प्रदर्शन',
  'Faculty Information and Contributions': 'शिक्षक जानकारी और योगदान',
  'Facilities and Technical Support': 'सुविधाएँ और तकनीकी सहायता',
  'Student Support Systems': 'विद्यार्थी सहायता प्रणाली',
  'Governance, Institutional Support and Financial Resources': 'शासन, संस्थागत सहायता और वित्तीय संसाधन',
  'marks potential': 'अंकों की संभावना',
  'open gaps': 'खुले अंतराल',
  verified: 'सत्यापित',
  pending: 'लंबित',
  critical: 'अत्यंत महत्वपूर्ण',
  'high priority': 'उच्च प्राथमिकता',
  'more marks in reach': 'और अंक पहुँच में',
  'View all': 'सभी देखें',
  Baseline: 'आधार रेखा',
  'First checkpoint': 'पहला पड़ाव',
  Improvement: 'सुधार',
  Week: 'सप्ताह',
  Month: 'माह',
  Unassigned: 'असाइन नहीं किया गया',
  'Submitted for review': 'समीक्षा के लिए प्रस्तुत',
  open: 'खुला',
  high: 'उच्च',
  medium: 'मध्यम',
  low: 'कम',
  'in progress': 'प्रगति पर',
  Overdue: 'अतिदेय',
  'Print localized PDF': 'स्थानीयकृत PDF प्रिंट करें',
  'Generated with jsPDF in your browser from the current workspace. The export is recorded in the audit trail and notifications. The print action uses the selected language and prints only the report preview.': 'आपके ब्राउज़र में वर्तमान कार्यक्षेत्र से jsPDF से बनाया गया। निर्यात ऑडिट ट्रेल और सूचनाओं में दर्ज किया जाता है। प्रिंट क्रिया चुनी गई भाषा का उपयोग करती है और केवल रिपोर्ट पूर्वावलोकन प्रिंट करती है।',
  // Account security, recovery and institutional account copy
  'Change password': 'पासवर्ड बदलें',
  'Confirm your current password, then set a new password of at least 8 characters. Other sessions will be signed out.': 'अपना वर्तमान पासवर्ड पुष्टि करें, फिर कम से कम 8 अक्षरों का नया पासवर्ड सेट करें। अन्य सत्र साइन आउट हो जाएँगे।',
  'Current password': 'वर्तमान पासवर्ड',
  'New password': 'नया पासवर्ड',
  'Confirm new password': 'नए पासवर्ड की पुष्टि करें',
  'Update password': 'पासवर्ड अपडेट करें',
  'Saving…': 'सहेजा जा रहा है…',
  'Password changed.': 'पासवर्ड बदल गया।',
  'Forgot password?': 'पासवर्ड भूल गए?',
  'Use a recovery code': 'रिकवरी कोड का उपयोग करें',
  'Back to sign in': 'साइन इन पर वापस जाएँ',
  'Password recovery': 'पासवर्ड रिकवरी',
  'Enter your institutional email above. If email delivery is configured, the server sends a one-time code. If email is not configured, ask an administrator for a recovery code.': 'ऊपर अपना संस्थागत ईमेल दर्ज करें। यदि ईमेल वितरण कॉन्फ़िगर है, तो सर्वर एक बार का कोड भेजता है। यदि ईमेल कॉन्फ़िगर नहीं है, तो प्रशासक से रिकवरी कोड माँगें।',
  'Sending…': 'भेजा जा रहा है…',
  'Send recovery instructions': 'रिकवरी निर्देश भेजें',
  'Reset with a recovery code': 'रिकवरी कोड से रीसेट करें',
  'Institutional email': 'संस्थागत ईमेल',
  'Recovery code': 'रिकवरी कोड',
  'Reset password': 'पासवर्ड रीसेट करें',
  'At least 8 characters': 'कम से कम 8 अक्षर',
  'Enter your institutional email address first.': 'पहले अपना संस्थागत ईमेल पता दर्ज करें।',
  'Recovery could not be started. Try again shortly.': 'रिकवरी शुरू नहीं हो सकी। थोड़ी देर बाद फिर प्रयास करें।',
  'If the address belongs to an active account, recovery instructions have been sent.': 'यदि यह पता किसी सक्रिय खाते का है, तो रिकवरी निर्देश भेज दिए गए हैं।',
  'Cannot reach the server. Check your connection and try again.': 'सर्वर से संपर्क नहीं हो सका। अपना कनेक्शन जाँचें और फिर प्रयास करें।',
  'Enter your institutional email address.': 'अपना संस्थागत ईमेल पता दर्ज करें।',
  'Enter the one-time recovery code.': 'एक बार का रिकवरी कोड दर्ज करें।',
  'Use a new password with at least 8 characters.': 'कम से कम 8 अक्षरों का नया पासवर्ड उपयोग करें।',
  'The recovery code is invalid or has expired.': 'रिकवरी कोड अमान्य है या समय समाप्त हो गया है।',
  'Password reset. Sign in with your new password.': 'पासवर्ड रीसेट हो गया। अपने नए पासवर्ड से साइन इन करें।',
  'Your Polytechnic': 'आपका पॉलिटेक्निक',
  'Internal readiness workspace · Not an official NBA tool': 'आंतरिक तैयारी कार्यक्षेत्र · आधिकारिक NBA उपकरण नहीं',
  'Institutional accounts': 'संस्थागत खाते',
  'Accounts, hashed passwords and role changes are stored on the server and recorded in the audit trail. New accounts need an initial password of at least 8 characters. Users can change their own password, and administrators can issue a one-time recovery code when email delivery is not configured.': 'खाते, हैश किए गए पासवर्ड और भूमिका परिवर्तन सर्वर पर संग्रहित होते हैं और ऑडिट ट्रेल में दर्ज होते हैं। नए खातों के लिए कम से कम 8 अक्षरों का प्रारंभिक पासवर्ड आवश्यक है। उपयोगकर्ता अपना पासवर्ड बदल सकते हैं, और ईमेल वितरण कॉन्फ़िगर न होने पर प्रशासक एक बार का रिकवरी कोड जारी कर सकता है।',
  'Try a different search, role or status. You can also add a new account.': 'कोई अन्य खोज, भूमिका या स्थिति आज़माएँ। आप नया खाता भी जोड़ सकते हैं।',
  'Working…': 'काम हो रहा है…',
  'Issue recovery code': 'रिकवरी कोड जारी करें',
  'One-time recovery code': 'एक बार का रिकवरी कोड',
  'Share this code privately with {name}. It works once and expires in {minutes} minutes.': 'यह कोड {name} के साथ निजी रूप से साझा करें। यह एक बार काम करता है और {minutes} मिनट में समाप्त हो जाता है।',
  'The code is stored only as a one-time hash. It is shown once and cannot be viewed again. The user enters it in the recovery form on the sign-in page with a new password.': 'कोड केवल एक बार के हैश के रूप में संग्रहित होता है। यह एक बार दिखाया जाता है और फिर नहीं देखा जा सकता। उपयोगकर्ता इसे साइन-इन पृष्ठ पर रिकवरी फ़ॉर्म में नए पासवर्ड के साथ दर्ज करता है।',
  'The account is active immediately and signs in with the initial password you set. Share it privately; the user can change it after signing in. Account creation is logged in the audit trail.': 'खाता तुरंत सक्रिय होता है और आपके सेट किए प्रारंभिक पासवर्ड से साइन इन करता है। इसे निजी रूप से साझा करें; उपयोगकर्ता साइन इन के बाद इसे बदल सकता है। खाता निर्माण ऑडिट ट्रेल में दर्ज होता है।',
  'Recovery code issued. Share it privately.': 'रिकवरी कोड जारी हो गया। इसे निजी रूप से साझा करें।',
  'Review institutional accounts, assign roles, add users and control account status. Role definitions are enforced by the server, route guards and workspace actions.': 'संस्थागत खातों की समीक्षा करें, भूमिकाएँ सौंपें, उपयोगकर्ता जोड़ें और खाता स्थिति नियंत्रित करें। भूमिका नियम सर्वर, रूट गार्ड और कार्यक्षेत्र क्रियाओं द्वारा लागू होते हैं।',
  'Institution name': 'संस्थान का नाम',
  'Accreditation Coordinator': 'प्रत्यायन समन्वयक',
  'Department Head': 'विभाग प्रमुख',
  'Institution name saved.': 'संस्थान का नाम सहेजा गया।',
  'Only an administrator can change the institution name.': 'केवल प्रशासक संस्थान का नाम बदल सकता है।',
  'Each academic year keeps its own evidence scope. Selecting another year changes which evidence year the workspace and reports use; it does not create historical data for that year.': 'प्रत्येक शैक्षणिक वर्ष का अपना प्रमाण दायरा होता है। दूसरा वर्ष चुनने पर कार्यक्षेत्र और रिपोर्ट उस वर्ष के प्रमाण का उपयोग करते हैं; इससे उस वर्ष का ऐतिहासिक डेटा नहीं बनता।',
  'Preferences below are saved in the Evident database and recorded in the audit trail where relevant. Language can also be changed from the top bar. Some preferences such as the review threshold are workspace-wide. Official accreditation decisions are never issued by Evident.': 'नीचे दी गई प्राथमिकताएँ Evident डेटाबेस में सहेजी जाती हैं और जहाँ लागू हो वहाँ ऑडिट ट्रेल में दर्ज होती हैं। भाषा ऊपरी पट्टी से भी बदली जा सकती है। कुछ प्राथमिकताएँ जैसे समीक्षा सीमा पूरे कार्यक्षेत्र पर लागू होती हैं। Evident कभी आधिकारिक प्रत्यायन निर्णय जारी नहीं करता।',
};

const MR: Dict = {
  'Calendar': 'दिनदर्शिका',
  'Compare': 'तुलना करा',
  'Warning': 'इशारा',
  'Body text': 'मुख्य मजकूर',
  'Caption': 'लहान टिप्पणी',
  'IBM Plex Sans for the workspace and Noto Sans Devanagari for Hindi and Marathi.': 'कार्यक्षेत्रासाठी IBM Plex Sans आणि हिंदी व मराठीसाठी Noto Sans Devanagari.',
  'Page heading': 'पृष्ठ शीर्षक',
  'Phosphor regular icons use a consistent weight and pair with clear labels.': 'Phosphor मधील नियमित चिन्हे एकसमान जाडीची असून त्यांना स्पष्ट लेबले आहेत.',
  'Readable hierarchy': 'वाचनीय क्रम',
  'Saved drafts persist in the workspace.': 'जतन केलेले मसुदे कार्यक्षेत्रात उपलब्ध राहतात.',
  'Section heading': 'विभाग शीर्षक',
  'Section label': 'विभाग लेबल',
  'Unsaved': 'जतन केलेले नाही',
  'Use a clear verb for each action. Keep routine secondary actions outlined.': 'प्रत्येक कृतीसाठी स्पष्ट क्रियापद वापरा. नेहमीच्या दुय्यम कृतींसाठी कडा असलेली बटणे वापरा.',
  'Use size and weight to distinguish headings, body text and captions.': 'शीर्षक, मुख्य मजकूर आणि टिप्पण्या वेगळ्या दिसण्यासाठी आकार आणि जाडी बदला.',
  'White': 'पांढरा',
  'Workspace colours, typography, icons, and component examples.': 'कार्यक्षेत्राचे रंग, अक्षररचना, चिन्हे आणि घटकांची उदाहरणे.',
  'Analysis': 'विश्लेषण',
  'Tasks': 'कामे',
  'Help': 'मदत',
  'Browse workspace': 'कार्यक्षेत्राची पृष्ठे पहा',
  'Workspace navigation': 'कार्यक्षेत्र नेव्हिगेशन',
  'Workspace pages': 'कार्यक्षेत्राची पृष्ठे',
  'Expand workspace navigation': 'कार्यक्षेत्र नेव्हिगेशन विस्तृत करा',
  'Collapse workspace navigation': 'कार्यक्षेत्र नेव्हिगेशन संक्षिप्त करा',
  'Skip to content': 'मुख्य मजकुराकडे जा',
  '{days} days remaining': '{days} दिवस शिल्लक',
  'Baseline {readiness}%': 'आधार पातळी {readiness}%',
  'About Evident': 'Evident विषयी',
  'Evidence for NBA accreditation': 'NBA मान्यतेसाठी पुरावे',
  'Organize your records by criterion, follow up on missing evidence, and prepare for review.': 'निकषांनुसार नोंदी लावा, उणीव असलेल्या पुराव्यांचा पाठपुरावा करा आणि पुनरावलोकनाची तयारी करा.',
  'Gap detection': 'उणिवा शोधणे',
  'Readiness reports': 'तयारी अहवाल',
  'Play background video': 'पार्श्वभूमीतील व्हिडिओ चालू करा',
  'Pause background video': 'पार्श्वभूमीतील व्हिडिओ थांबवा',
  'Welcome, {name}': 'स्वागत आहे, {name}',
  'Priority actions': 'प्राधान्याची कामे',
  'Hosting setup key': 'होस्टिंग सेटअप की',
  'Department access is scoped to this selection.': 'विभागाचा प्रवेश या निवडीपुरता आहे.',
  '40% — lower threshold for suggestions': '40% — सूचनांसाठी कमी मर्यादा',
  'Current department readiness and institution-wide reference values.': 'विभागाची सध्याची तयारी आणि संस्थेची संदर्भ मूल्ये.',
  'Evidence change': 'पुराव्यांमधील बदल',
  'illustrative program marks': 'अभ्यासक्रमाचे अंदाजित गुण',
  'Live values from the current workspace.': 'सध्याच्या कार्यक्षेत्रातील अद्ययावत मूल्ये.',
  'Live workspace': 'सध्याचे कार्यक्षेत्र',
  'Marks /': 'गुण /',
  'Marks change': 'गुणांमधील बदल',
  'marks est.': 'अंदाजित गुण',
  'No deadline set': 'अंतिम मुदत निश्चित केलेली नाही',
  'No saved baseline': 'प्रारंभिक मोजमाप जतन केलेले नाही',
  'Readiness and illustrative marks across preserved snapshots.': 'जतन केलेल्या स्नॅपशॉटमधील तयारी आणि अंदाजित गुण.',
  'Readiness change': 'तयारीमधील बदल',
  'Select the current workspace cycle and active framework to generate an audit pack.': 'लेखापरीक्षण संच तयार करण्यासाठी सध्याचे कार्यक्षेत्र चक्र आणि सक्रिय आराखडा निवडा.',
  'Select a department': 'विभाग निवडा',
  'The review deadline has passed.': 'आढाव्याची अंतिम मुदत संपली आहे.',
  'Use milestone comparisons to review department-specific history.': 'विभागाचा इतिहास पाहण्यासाठी टप्प्यांची तुलना करा.',
  Workspace: 'कार्यक्षेत्र',
  'Evidence management': 'पुरावा व्यवस्थापन',
  'Accreditation intelligence': 'प्रत्यायन बुद्धिमत्ता',
  'Progress & reporting': 'प्रगती आणि अहवाल',
  'Progress & reports': 'प्रगती आणि अहवाल',
  'Accreditation analysis': 'प्रत्यायन विश्लेषण',
  'Tasks & reminders': 'कार्ये आणि स्मरणपत्रे',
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
  'Assignment & deadline': 'नियुक्ती आणि मुदत',
  'Save changes': 'बदल जतन करा',
  Task: 'कार्य',
  'Task details': 'कार्य तपशील',
  'Task assignment updated.': 'कार्य नियुक्ती अद्यतनित झाली.',
  'Vision & PEOs': 'दृष्टी आणि PEO',
  'Curriculum & T-L': 'अभ्यासक्रम आणि अध्ययन-अध्यापन',
  'COs & POs': 'CO आणि PO',
  'Student Performance': 'विद्यार्थी कामगिरी',
  Faculty: 'शिक्षक',
  Facilities: 'सुविधा',
  'Continuous Improvement': 'सतत सुधारणा',
  'Student Support': 'विद्यार्थी सहाय्य',
  Governance: 'कारभार',
  'Vision, Mission and Program Educational Objectives': 'दृष्टी, ध्येय आणि कार्यक्रम शैक्षणिक उद्दिष्टे',
  'Program Curriculum and Teaching–Learning Processes': 'कार्यक्रम अभ्यासक्रम आणि अध्ययन–अध्यापन प्रक्रिया',
  'Course Outcomes and Program Outcomes': 'अभ्यासक्रम परिणाम आणि कार्यक्रम परिणाम',
  "Students' Performance": 'विद्यार्थी कामगिरी',
  'Faculty Information and Contributions': 'शिक्षक माहिती आणि योगदान',
  'Facilities and Technical Support': 'सुविधा आणि तांत्रिक सहाय्य',
  'Student Support Systems': 'विद्यार्थी सहाय्य प्रणाली',
  'Governance, Institutional Support and Financial Resources': 'कारभार, संस्थात्मक सहाय्य आणि आर्थिक संसाधने',
  'marks potential': 'गुणांची शक्यता',
  'open gaps': 'खुली अंतरे',
  verified: 'पडताळलेले',
  pending: 'प्रलंबित',
  critical: 'अत्यंत महत्त्वाचे',
  'high priority': 'उच्च प्राधान्य',
  'more marks in reach': 'अधिक गुण पोहोचेत',
  'View all': 'सर्व पहा',
  Baseline: 'आधाररेखा',
  'First checkpoint': 'पहिला टप्पा',
  Improvement: 'सुधारणा',
  Week: 'आठवडा',
  Month: 'महिना',
  Unassigned: 'नियुक्त नाही',
  'Submitted for review': 'पुनरावलोकनासाठी सादर',
  open: 'खुले',
  high: 'उच्च',
  medium: 'मध्यम',
  low: 'कमी',
  'in progress': 'प्रगतीपथावर',
  Overdue: 'मुदत उलटली',
  'Print localized PDF': 'स्थानिकीकृत PDF प्रिंट करा',
  'Generated with jsPDF in your browser from the current workspace. The export is recorded in the audit trail and notifications. The print action uses the selected language and prints only the report preview.': 'तुमच्या ब्राउझरमध्ये सध्याच्या कार्यक्षेत्रावरून jsPDF ने तयार केले. निर्यात ऑडिट ट्रेल आणि सूचनांमध्ये नोंदवले जाते. प्रिंट क्रिया निवडलेली भाषा वापरते आणि फक्त अहवाल पूर्वावलोकन प्रिंट करते.',
  // Account security, recovery and institutional account copy
  'Change password': 'पासवर्ड बदला',
  'Confirm your current password, then set a new password of at least 8 characters. Other sessions will be signed out.': 'तुमचा सध्याचा पासवर्ड निश्चित करा, मग किमान 8 अक्षरांचा नवीन पासवर्ड सेट करा. इतर सत्र साइन आउट होतील.',
  'Current password': 'सध्याचा पासवर्ड',
  'New password': 'नवीन पासवर्ड',
  'Confirm new password': 'नवीन पासवर्डची पुष्टी करा',
  'Update password': 'पासवर्ड अद्ययावत करा',
  'Saving…': 'जतन होत आहे…',
  'Password changed.': 'पासवर्ड बदलला.',
  'Forgot password?': 'पासवर्ड विसरलात?',
  'Use a recovery code': 'रिकव्हरी कोड वापरा',
  'Back to sign in': 'साइन इनवर परत जा',
  'Password recovery': 'पासवर्ड रिकव्हरी',
  'Enter your institutional email above. If email delivery is configured, the server sends a one-time code. If email is not configured, ask an administrator for a recovery code.': 'वर तुमचा संस्थात्मक ईमेल टाका. ईमेल वितरण कॉन्फिगर असल्यास सर्व्हर एकवेळचा कोड पाठवतो. ईमेल कॉन्फिगर नसल्यास प्रशासकाकडून रिकव्हरी कोड मागा.',
  'Sending…': 'पाठवत आहे…',
  'Send recovery instructions': 'रिकव्हरी सूचना पाठवा',
  'Reset with a recovery code': 'रिकव्हरी कोडने रीसेट करा',
  'Institutional email': 'संस्थात्मक ईमेल',
  'Recovery code': 'रिकव्हरी कोड',
  'Reset password': 'पासवर्ड रीसेट करा',
  'At least 8 characters': 'किमान 8 अक्षरे',
  'Enter your institutional email address first.': 'आधी तुमचा संस्थात्मक ईमेल पत्ता टाका.',
  'Recovery could not be started. Try again shortly.': 'रिकव्हरी सुरू होऊ शकली नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.',
  'If the address belongs to an active account, recovery instructions have been sent.': 'हा पत्ता सक्रिय खात्याचा असल्यास रिकव्हरी सूचना पाठवण्यात आल्या आहेत.',
  'Cannot reach the server. Check your connection and try again.': 'सर्व्हरशी संपर्क होऊ शकला नाही. तुमचे कनेक्शन तपासा आणि पुन्हा प्रयत्न करा.',
  'Enter your institutional email address.': 'तुमचा संस्थात्मक ईमेल पत्ता टाका.',
  'Enter the one-time recovery code.': 'एकवेळचा रिकव्हरी कोड टाका.',
  'Use a new password with at least 8 characters.': 'किमान 8 अक्षरांचा नवीन पासवर्ड वापरा.',
  'The recovery code is invalid or has expired.': 'रिकव्हरी कोड अवैध आहे किंवा त्याची मुदत संपली आहे.',
  'Password reset. Sign in with your new password.': 'पासवर्ड रीसेट झाला. तुमच्या नवीन पासवर्डने साइन इन करा.',
  'Your Polytechnic': 'तुमचे पॉलिटेक्निक',
  'Internal readiness workspace · Not an official NBA tool': 'आंतरिक तयारी कार्यक्षेत्र · अधिकृत NBA साधन नाही',
  'Institutional accounts': 'संस्थात्मक खाती',
  'Accounts, hashed passwords and role changes are stored on the server and recorded in the audit trail. New accounts need an initial password of at least 8 characters. Users can change their own password, and administrators can issue a one-time recovery code when email delivery is not configured.': 'खाती, हॅश केलेले पासवर्ड आणि भूमिका बदल सर्व्हरवर साठवले जातात आणि ऑडिट ट्रेलमध्ये नोंदवले जातात. नवीन खात्यांसाठी किमान 8 अक्षरांचा प्रारंभिक पासवर्ड आवश्यक आहे. वापरकर्ते स्वतःचा पासवर्ड बदलू शकतात, आणि ईमेल वितरण कॉन्फिगर नसल्यास प्रशासक एकवेळचा रिकव्हरी कोड जारी करू शकतो.',
  'Try a different search, role or status. You can also add a new account.': 'दुसरा शोध, भूमिका किंवा स्थिती वापरून पहा. तुम्ही नवीन खातेही जोडू शकता.',
  'Working…': 'काम सुरू आहे…',
  'Issue recovery code': 'रिकव्हरी कोड जारी करा',
  'One-time recovery code': 'एकवेळचा रिकव्हरी कोड',
  'Share this code privately with {name}. It works once and expires in {minutes} minutes.': 'हा कोड {name} यांच्यासोबत खाजगीपणे सांगा. तो एकदाच चालतो आणि {minutes} मिनिटांत संपतो.',
  'The code is stored only as a one-time hash. It is shown once and cannot be viewed again. The user enters it in the recovery form on the sign-in page with a new password.': 'कोड फक्त एकवेळच्या हॅशच्या रूपात साठवला जातो. तो एकदाच दाखवला जातो आणि पुन्हा पाहता येत नाही. वापरकर्ता तो साइन-इन पानावरील रिकव्हरी फॉर्ममध्ये नवीन पासवर्डसह टाकतो.',
  'The account is active immediately and signs in with the initial password you set. Share it privately; the user can change it after signing in. Account creation is logged in the audit trail.': 'खाते लगेच सक्रिय होते आणि तुम्ही सेट केलेल्या प्रारंभिक पासवर्डने साइन इन होते. तो खाजगीपणे सांगा; वापरकर्ता साइन इन केल्यावर तो बदलू शकतो. खाते तयार झल्याची नोंद ऑडिट ट्रेलमध्ये होते.',
  'Recovery code issued. Share it privately.': 'रिकव्हरी कोड जारी झाला. तो खाजगीपणे सांगा.',
  'Review institutional accounts, assign roles, add users and control account status. Role definitions are enforced by the server, route guards and workspace actions.': 'संस्थात्मक खाती तपासा, भूमिका नेमा, वापरकर्ते जोडा आणि खात्याची स्थिती नियंत्रित करा. भूमिका नियम सर्व्हर, रूट गार्ड आणि कार्यक्षेत्र क्रियांद्वारे लागू होतात.',
  'Institution name': 'संस्थेचे नाव',
  'Accreditation Coordinator': 'मान्यता समन्वयक',
  'Department Head': 'विभाग प्रमुख',
  'Institution name saved.': 'संस्थेचे नाव जतन केले.',
  'Only an administrator can change the institution name.': 'फक्त प्रशासक संस्थेचे नाव बदलू शकतो.',
  'Each academic year keeps its own evidence scope. Selecting another year changes which evidence year the workspace and reports use; it does not create historical data for that year.': 'प्रत्येक शैक्षणिक वर्षाचा स्वतःचा पुरावा दायरा असतो. दुसरे वर्ष निवडल्यास कार्यक्षेत्र आणि अहवाल त्या वर्षाचा पुरावा वापरतात; त्यामुळे त्या वर्षाचा ऐतिहासिक डेटा तयार होत नाही.',
  'Preferences below are saved in the Evident database and recorded in the audit trail where relevant. Language can also be changed from the top bar. Some preferences such as the review threshold are workspace-wide. Official accreditation decisions are never issued by Evident.': 'खालील प्राधान्ये Evident डेटाबेसमध्ये जतन होतात आणि लागू तिथे ऑडिट ट्रेलमध्ये नोंदवली जातात. भाषा वरच्या पट्टीतूनही बदलता येते. समीक्षा मर्यादेसारखी काही प्राधान्ये संपूर्ण कार्यक्षेत्रावर लागू होतात. Evident कधीही अधिकृत प्रत्यायन निर्णय जारी करत नाही.',
};

const EXTRA_HI: Dict = {};
const EXTRA_MR: Dict = {};
for (const [key, value] of Object.entries(GENERATED_TRANSLATIONS)) {
  if (value.hi) EXTRA_HI[key] = value.hi;
  if (value.mr) EXTRA_MR[key] = value.mr;
}

// Pattern translations for runtime messages with interpolated values (for example toast texts).
// Matching is anchored on the complete English message; captured values stay unchanged.
type PatternRule = { en: string; hi: string; mr: string; re: RegExp };
const PATTERN_RULES: PatternRule[] = (PATTERNS as { en: string; hi: string; mr: string }[]).map((p) => ({
  ...p,
  re: new RegExp(p.en),
}));

// Curated entries override generated draft translations where both exist.
const DICTS: Record<Language, Dict> = {
  en: EN,
  hi: { ...EXTRA_HI, ...HI },
  mr: { ...EXTRA_MR, ...MR },
};

/**
 * Applies the selected dictionary to static JSX and runtime data that is not explicitly
 * wrapped with t(). Original English text is retained so switching back to English or to
 * another language is lossless. Code, preformatted blocks and opted-out regions are skipped.
 */
const MONTH_BASE: Record<string, { hi: string; mr: string }> = {
  january: { hi: 'जनवरी', mr: 'जानेवारी' },
  february: { hi: 'फ़रवरी', mr: 'फेब्रुवारी' },
  march: { hi: 'मार्च', mr: 'मार्च' },
  april: { hi: 'अप्रैल', mr: 'एप्रिल' },
  may: { hi: 'मई', mr: 'मे' },
  june: { hi: 'जून', mr: 'जून' },
  july: { hi: 'जुलाई', mr: 'जुलै' },
  august: { hi: 'अगस्त', mr: 'ऑगस्ट' },
  september: { hi: 'सितंबर', mr: 'सप्टेंबर' },
  october: { hi: 'अक्तूबर', mr: 'ऑक्टोबर' },
  november: { hi: 'नवंबर', mr: 'नोव्हेंबर' },
  december: { hi: 'दिसंबर', mr: 'डिसेंबर' },
  jan: { hi: 'जन॰', mr: 'जाने' },
  feb: { hi: 'फ़र॰', mr: 'फेब्रु' },
  mar: { hi: 'मार्च', mr: 'मार्च' },
  apr: { hi: 'अप्रैल', mr: 'एप्रि' },
  jun: { hi: 'जून', mr: 'जून' },
  jul: { hi: 'जुल॰', mr: 'जुलै' },
  aug: { hi: 'अग॰', mr: 'ऑग' },
  sep: { hi: 'सित॰', mr: 'सप्टें' },
  oct: { hi: 'अक्तू॰', mr: 'ऑक्टो' },
  nov: { hi: 'नव॰', mr: 'नोव्हें' },
  dec: { hi: 'दिस॰', mr: 'डिसें' },
};

const MONTH_NAMES: Record<'hi' | 'mr', Record<string, string>> = {
  hi: Object.fromEntries(Object.entries(MONTH_BASE).map(([k, v]) => [k, v.hi])),
  mr: Object.fromEntries(Object.entries(MONTH_BASE).map(([k, v]) => [k, v.mr])),
};

type TextState = { orig: string; applied: string; lang: Language };
type AttrState = { orig: string; applied: string; lang: Language };
// Kept across language changes so switching back to English restores the exact source text.
const domTextState = new WeakMap<Text, TextState>();
const domAttrState = new WeakMap<Element, Map<string, AttrState>>();

function useDomTranslation(lang: Language) {
  useEffect(() => {
    const dict = lang === 'en' ? null : DICTS[lang];
    const textState = domTextState;
    const attrState = domAttrState;
    const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
    const SKIP = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA']);

    const translateValue = (orig: string): string => {
      if (!dict || !orig.trim()) return orig;
      const key = orig.replace(/\s+/g, ' ').trim();
      let hit = dict[key];
      if (!hit) {
        for (const rule of PATTERN_RULES) {
          if (rule.re.test(key)) {
            hit = key.replace(rule.re, rule[lang as 'hi' | 'mr']);
            break;
          }
        }
      }
      if (!hit) return orig;
      const lead = orig.match(/^\s*/)?.[0] ?? '';
      const trail = orig.match(/\s*$/)?.[0] ?? '';
      return lead + hit + trail;
    };

    const localize = (text: string) => {
      if (lang === 'en') return text;
      let out = localizeDigitsInText(text, lang);
      const months = MONTH_NAMES[lang];
      out = out.replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/gi, (tok) => months[tok.toLowerCase()] ?? tok);
      return out;
    };

    const skipped = (el: Element | null): boolean => {
      if (!el) return false;
      if (SKIP.has(el.tagName)) return true;
      return Boolean(el.closest('[data-no-translate], [contenteditable="true"]'));
    };

    const processText = (node: Text) => {
      if (skipped(node.parentElement)) return;
      const cur = node.nodeValue ?? '';
      const st = textState.get(node);
      if (st && cur === st.applied && st.lang === lang) return;
      // Same rendered text with a different language: re-translate from the saved English source.
      const orig = st && (cur === st.applied || cur === st.orig) ? st.orig : cur;
      const next = lang === 'en' ? orig : localize(translateValue(orig));
      textState.set(node, { orig, applied: next, lang });
      if (next !== cur) node.nodeValue = next;
    };

    const processAttr = (el: Element, name: string) => {
      if (skipped(el)) return;
      const cur = el.getAttribute(name);
      if (cur === null) return;
      let map = attrState.get(el);
      if (!map) {
        map = new Map();
        attrState.set(el, map);
      }
      const st = map.get(name);
      if (st && cur === st.applied && st.lang === lang) return;
      const orig = st && (cur === st.applied || cur === st.orig) ? st.orig : cur;
      const next = lang === 'en' ? orig : localize(translateValue(orig));
      map.set(name, { orig, applied: next, lang });
      if (next !== cur) el.setAttribute(name, next);
    };

    const processElement = (el: Element) => {
      for (const name of ATTRS) if (el.hasAttribute(name)) processAttr(el, name);
    };

    const processTree = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) {
        processText(root as Text);
        return;
      }
      if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n = walker.nextNode();
      while (n) {
        processText(n as Text);
        n = walker.nextNode();
      }
      if (root.nodeType === Node.ELEMENT_NODE) processElement(root as Element);
      (root as Element).querySelectorAll?.('[placeholder],[title],[aria-label],[alt]').forEach(processElement);
    };

    const onNumericInput = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      if (target.dataset.preserveDigits !== undefined) return;
      const numeric = target.inputMode === 'numeric' || target.inputMode === 'decimal' || target.getAttribute('type') === 'number';
      if (!numeric || !/[०-९٠-٩۰-۹]/.test(target.value)) return;
      const normalized = normalizeDigits(target.value);
      const proto = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      setter?.call(target, normalized);
      target.dispatchEvent(new Event('input', { bubbles: true }));
    };
    document.addEventListener('input', onNumericInput, true);

    processTree(document.body);
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData') processText(m.target as Text);
        else if (m.type === 'attributes' && m.attributeName && m.target instanceof Element) processAttr(m.target, m.attributeName);
        else if (m.type === 'childList') m.addedNodes.forEach(processTree);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    return () => {
      observer.disconnect();
      document.removeEventListener('input', onNumericInput, true);
    };
  }, [lang]);
}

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

  // Keep date, number, relative-time and file-size formatters on the selected locale.
  setFormatLanguage(lang);
  useDomTranslation(lang);

  useEffect(() => {
    setFormatLanguage(lang);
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
