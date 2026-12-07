/**
 * Starter knowledge base: general, cautious answers a clinic can start from.
 * They are inserted as DRAFTS: the AI never uses them until a doctor of that
 * clinic reads, edits and approves each one (Design Document Section 5).
 * No medicines, doses or diagnoses; each sends warning signs to the clinic.
 */
export type StarterEntry = { topic: string; question: string; answer_ur: string; answer_en: string };

export const STARTER_KB: StarterEntry[] = [
  {
    topic: "diet",
    question: "What should I eat during pregnancy? / Hamal mein kya khana chahiye?",
    answer_ur: "روزانہ گھر کا سادہ، تازہ کھانا کھائیں: دالیں، سبزیاں، پھل، دودھ یا دہی، انڈا یا گوشت اور روٹی۔ دن میں تھوڑا تھوڑا کئی بار کھائیں اور صاف پانی زیادہ پئیں۔ کچا یا ادھ پکا گوشت اور انڈا نہ کھائیں۔",
    answer_en: "Eat simple, fresh home food every day: lentils, vegetables, fruit, milk or yogurt, eggs or meat, and roti. Eat small meals several times a day and drink plenty of clean water. Avoid raw or undercooked meat and eggs.",
  },
  {
    topic: "symptoms",
    question: "I feel nausea and vomiting in the morning / Subah ulti aur matli hoti hai",
    answer_ur: "شروع کے مہینوں میں متلی عام طور پر ہوتی ہے۔ صبح اٹھ کر سوکھی چیز جیسے بسکٹ یا رس کھائیں، تھوڑا تھوڑا کھائیں اور پانی گھونٹ گھونٹ پئیں۔ اگر کچھ بھی پیٹ میں نہ رکے، پیشاب کم آئے یا چکر آئیں تو آج ہی کلینک آئیں۔",
    answer_en: "Nausea is common in the early months. Eat something dry like a biscuit or rusk after waking, eat small amounts often and sip water. If nothing stays down, you pass little urine or feel dizzy, come to the clinic today.",
  },
  {
    topic: "dos_donts",
    question: "How much rest and sleep do I need? Which side should I sleep on?",
    answer_ur: "رات کو کم از کم 8 گھنٹے سوئیں اور دن میں تھوڑا آرام کریں۔ آخری مہینوں میں کروٹ لے کر، خاص طور پر بائیں کروٹ سونا بہتر ہے۔ بھاری وزن نہ اٹھائیں۔",
    answer_en: "Sleep at least 8 hours at night and rest a little during the day. In the later months it is better to sleep on your side, especially the left side. Do not lift heavy weights.",
  },
  {
    topic: "dos_donts",
    question: "Can I walk or do housework during pregnancy?",
    answer_ur: "اگر ڈاکٹر نے منع نہیں کیا تو روزانہ ہلکی چہل قدمی اور گھر کے ہلکے کام ٹھیک ہیں۔ تھکن ہو تو آرام کریں۔ پیٹ میں درد، خون آنا یا پانی نکلنا ہو تو کام چھوڑ کر فوراً کلینک یا ہسپتال جائیں۔",
    answer_en: "If your doctor has not told you otherwise, a daily light walk and light housework are fine. Rest when you feel tired. If you have tummy pain, bleeding or leaking water, stop and go to the clinic or hospital at once.",
  },
  {
    topic: "symptoms",
    question: "When will I feel the baby move? How do I count kicks?",
    answer_ur: "زیادہ تر مائیں 18 سے 22 ہفتوں کے درمیان بچے کی حرکت محسوس کرتی ہیں۔ آخری مہینوں میں روزانہ ایک وقت لیٹ کر حرکت گنیں۔ اگر بچے کی حرکت معمول سے کم لگے تو انتظار نہ کریں، فوراً کلینک یا ہسپتال جائیں۔",
    answer_en: "Most mothers feel the baby move between 18 and 22 weeks. In the later months, lie down at the same time each day and count the movements. If the baby moves less than usual, do not wait: go to the clinic or hospital at once.",
  },
  {
    topic: "appointments",
    question: "How often should I come for check-ups? / Checkup ke liye kab aana hai?",
    answer_ur: "حمل کے دوران کم از کم 8 بار معائنہ ضروری ہے، اور آخری مہینوں میں زیادہ بار۔ اگلی تاریخ کے لیے کلینک کو کال کریں یا یہاں لکھیں، ٹیم وقت دے دے گی۔",
    answer_en: "You need at least 8 check-ups during pregnancy, and more often in the last months. To book your next visit, call the clinic or write here and the team will give you a time.",
  },
  {
    topic: "vaccines",
    question: "Which vaccines does my baby need? / Bache ko konse teeke lagenge?",
    answer_ur: "پیدائش کے فوراً بعد اور پھر 6، 10 اور 14 ہفتوں پر، اور 9 اور 15 مہینوں پر حکومت کے حفاظتی ٹیکے (EPI) لگتے ہیں۔ کلینک آپ کو ہر ٹیکے سے پہلے یاد دہانی بھیجے گا۔ بچے کا ٹیکوں کا کارڈ سنبھال کر رکھیں۔",
    answer_en: "Government vaccines (EPI) are given at birth, then at 6, 10 and 14 weeks, and at 9 and 15 months. The clinic will remind you before each one. Keep your baby's vaccination card safe.",
  },
  {
    topic: "baby_care",
    question: "How should I breastfeed my newborn? / Doodh kaise pilana hai?",
    answer_ur: "پیدائش کے پہلے گھنٹے میں دودھ پلانا شروع کریں۔ پہلا گاڑھا پیلا دودھ بچے کے لیے بہت فائدہ مند ہے۔ پہلے 6 مہینے صرف ماں کا دودھ دیں، پانی یا گھٹی نہیں۔ اگر بچہ دودھ نہ پیے یا بہت سست ہو تو فوراً ہسپتال جائیں۔",
    answer_en: "Start breastfeeding in the first hour after birth. The first thick yellow milk is very good for the baby. Give only breast milk for the first 6 months, no water or ghutti. If the baby does not feed or is very sleepy, go to hospital at once.",
  },
  {
    topic: "general",
    question: "Can I travel during pregnancy?",
    answer_ur: "عام طور پر چھوٹا سفر ٹھیک ہے، لیکن لمبے سفر سے پہلے ڈاکٹر سے پوچھیں۔ سفر میں ہر ایک دو گھنٹے بعد رک کر چلیں اور پانی پیتی رہیں۔ آخری مہینے میں لمبا سفر نہ کریں۔",
    answer_en: "Short trips are usually fine, but ask your doctor before a long journey. Stop and walk every one or two hours and keep drinking water. Avoid long journeys in the last month.",
  },
  {
    topic: "general",
    question: "What should I keep ready for delivery? / Delivery ke liye kya tayyari karni hai?",
    answer_ur: "ہسپتال کا بیگ تیار رکھیں: شناختی کارڈ، کلینک کا کارڈ اور رپورٹس، کپڑے، بچے کے کپڑے اور کمبل۔ سواری کا انتظام اور خون دینے والے ایک دو رشتہ دار پہلے سے طے کر لیں۔",
    answer_en: "Keep a hospital bag ready: ID card, clinic card and reports, clothes, baby clothes and a blanket. Arrange transport and one or two relatives who can donate blood in advance.",
  },
];
