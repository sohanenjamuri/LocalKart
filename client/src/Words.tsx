import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Moon, Sun, Mic, X } from "lucide-react";

export const Language = createContext("en");
export const Appearance = createContext<{
  dark: boolean;
  change: (prefs: { language?: string; dark?: boolean }) => void;
}>({ dark: false, change: () => {} });
export function translate(language: string, key: string): string {
  if (key.startsWith("Price drop · "))
    return translate(language, "Price drop") + key.slice(10);
  const pair = Object.hasOwn(translations, key) ? translations[key] : undefined;
  return pair?.[language === "hi" ? 0 : language === "te" ? 1 : 2] || key;
}
export function useWords() {
  const lang = useContext(Language);
  return (key: string) => translate(lang, key);
}
export function Display() {
  const lang = useContext(Language),
    { dark, change } = useContext(Appearance),
    t = useWords();
  return (
    <div className="displayPrefs">
      <select
        aria-label={t("Language")}
        value={lang}
        onChange={(e) => change({ language: e.target.value })}
      >
        <option value="en">English</option>
        <option value="hi">हिन्दी</option>
        <option value="te">తెలుగు</option>
      </select>
      <button
        type="button"
        aria-label={t(dark ? "Light mode" : "Dark mode")}
        onClick={() => change({ dark: !dark })}
      >
        {dark ? <Sun size={19} /> : <Moon size={19} />}
      </button>
    </div>
  );
}
type Recognition = {
  lang: string;
  start: () => void;
  abort: () => void;
  onresult: (e: { results: { transcript: string }[][] }) => void;
  onerror: () => void;
  onend: () => void;
};
type Speech = new () => Recognition;
export function Voice({
  onText,
  note,
}: {
  onText: (q: string) => void;
  note: (s: string) => void;
}) {
  const lang = useContext(Language),
    t = useWords(),
    [active, set] = useState(false),
    ref = useRef<Recognition | null>(null);
  useEffect(
    () => () => {
      const r = ref.current;
      ref.current = null;
      r?.abort();
    },
    [],
  );
  function start() {
    if (ref.current) {
      const r = ref.current;
      ref.current = null;
      r.abort();
      set(false);
      return;
    }
    const w = window as Window & {
      SpeechRecognition?: Speech;
      webkitSpeechRecognition?: Speech;
    };
    const API = w.SpeechRecognition || w.webkitSpeechRecognition;
    const fallback = () => {
      set(false);
      ref.current = null;
      note(t("Voice unavailable. Type your search instead."));
    };
    if (!API) return fallback();
    try {
      const r = (ref.current = new API());
      r.lang = lang + "-IN";
      r.onresult = (e) => {
        const q = e.results[0][0].transcript.trim();
        if (q && ref.current === r) onText(q);
      };
      r.onerror = () => {
        if (ref.current === r) fallback();
      };
      r.onend = () => {
        if (ref.current === r) {
          ref.current = null;
          set(false);
        }
      };
      r.start();
      set(true);
    } catch {
      fallback();
    }
  }
  return (
    <button
      type="button"
      className="voiceSearch"
      aria-pressed={active}
      aria-label={t(active ? "Stop listening" : "Voice search")}
      onClick={start}
    >
      {active ? <X size={19} /> : <Mic size={19} />}
    </button>
  );
}
export function Skeleton() {
  const t = useWords();
  return (
    <div className="loadingGrid" role="status">
      <span className="sr-only">{t("Loading…")}</span>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} />
      ))}
    </div>
  );
}
export function Toasts() {
  const [notice, set] = useState(""),
    t = useWords();
  useEffect(() => {
    let timer: number;
    function show(e: Event) {
      set((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => set(""), 4000);
    }
    window.addEventListener("lk-toast", show);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("lk-toast", show);
    };
  }, []);
  return notice ? (
    <div className="globalToast" role="status">
      {t(notice)}
      <button onClick={() => set("")} aria-label={t("Close")}>
        <X size={16} />
      </button>
    </div>
  ) : null;
}
export function toast(text: string) {
  window.dispatchEvent(new CustomEvent("lk-toast", { detail: text }));
}
const translations: Record<string, string[]> = Object.fromEntries(
  `
Store pickup|दुकान से पिकअप|దుకాణం నుంచి పికప్
Delivers here|यहाँ डिलीवरी|ఇక్కడ డెలివరీ
Changes saved|बदलाव सहेजे गए|మార్పులు సేవ్ అయ్యాయి
added to cart|कार्ट में जोड़ा|కార్ట్‌లో చేర్చాం
Explore all products|सभी उत्पाद देखें|అన్ని వస్తువులు చూడండి
No matching products|कोई उत्पाद नहीं मिला|వస్తువులు కనబడలేదు
Items before discounts|छूट से पहले|తగ్గింపుకు ముందు
Product savings|उत्पाद पर बचत|ఆదా
Coupon|कूपन|కూపన్
Recheck prices & stock|दाम और स्टॉक जाँचें|ధరలు, స్టాక్ మళ్లీ తనిఖీ చేయండి
Choose delivery or pickup at checkout.|चेकआउट पर डिलीवरी या पिकअप चुनें।|చెకౌట్‌లో డెలివరీ లేదా పికప్ ఎంచుకోండి.
Your orders|आपके ऑर्डर|మీ ఆర్డర్లు
Filter by status|स्थिति से छाँटें|స్థితి ప్రకారం
All statuses|सभी स्थितियाँ|అన్ని స్థితులు
Customer reviews|ग्राहक समीक्षाएँ|వినియోగదారుల సమీక్షలు
Product reviews|उत्पाद समीक्षाएँ|ఉత్పత్తి సమీక్షలు
Recipient|प्राप्तकर्ता|స్వీకర్త
Phone|फ़ोन|ఫోన్
Street address|पता|వీధి చిరునామా
Street, area and city|गली, क्षेत्र और शहर|వీధి, ప్రాంతం, నగరం
PIN code|पिन कोड|పిన్ కోడ్
Latitude|अक्षांश|అక్షాంశం
Longitude|देशांतर|రేఖాంశం
Label (optional)|लेबल (वैकल्पिक)|పేరు (ఐచ్ఛికం)
Refresh|फिर से लोड करें|రిఫ్రెష్
Back to workspace|कार्यस्थल|పని స్థలానికి తిరిగి
Order details|ऑर्डर विवरण|ఆర్డర్ వివరాలు
Order summary|ऑर्डर सारांश|ఆర్డర్ సారాంశం
Store total|दुकान का कुल|దుకాణం మొత్తం
Payment|भुगतान|చెల్లింపు
Paid|भुगतान किया|చెల్లించారు
Failed|असफल|విఫలమైంది
Refunded|पैसे लौटाए गए|డబ్బు తిరిగిచ్చారు
Pending|लंबित|పెండింగ్
Estimated total|अनुमानित कुल|అంచనా మొత్తం
Browse coupons|कूपन देखें|కూపన్లు చూడండి
Estimated delivery|अनुमानित डिलीवरी|అంచనా డెలివరీ
Delivery within|डिलीवरी सीमा|డెలివరీ పరిధి
Pickup only|केवल पिकअप|పికప్ మాత్రమే
available|उपलब्ध|అందుబాటులో
Available stock|उपलब्ध स्टॉक|అందుబాటులో ఉన్న స్టాక్
Results for|खोज परिणाम|ఫలితాలు
No reviews yet.|अभी कोई समीक्षा नहीं।|ఇంకా సమీక్షలు లేవు.
Report review|समीक्षा की शिकायत करें|సమీక్షపై ఫిర్యాదు
Set location to filter distance|दूरी के लिए स्थान चुनें|దూరం కోసం స్థానం ఎంచుకోండి
Set|चुनें|ఎంచుకోండి
Search store address or PIN code|दुकान का पता या पिन कोड खोजें|దుకాణం చిరునామా లేదా పిన్ వెతకండి
Use a shop as your reference point|संदर्भ के लिए दुकान चुनें|సూచన కోసం దుకాణం ఎంచుకోండి
Distances are straight-line estimates. With permission, we detect your position for this session. Your delivery address sets the final charge.|दूरी सीधी रेखा का अनुमान है। अनुमति मिलने पर स्थान इस सत्र के लिए रखा जाता है। अंतिम शुल्क डिलीवरी पते से तय होता है।|దూరం సరళరేఖలో అంచనా. అనుమతితో స్థానాన్ని ఈ సెషన్‌లో ఉంచుతాం. చివరి రుసుము డెలివరీ చిరునామాపై ఆధారపడుతుంది.
Manual location|चुना स्थान|ఎంచుకున్న స్థానం
Sign in as a customer|ग्राहक के रूप में साइन इन करें|కస్టమర్‌గా సైన్ ఇన్ చేయండి
Vendor sign in|विक्रेता साइन इन|విక్రేత సైన్ ఇన్
Manage your store, orders and earnings.|दुकान, ऑर्डर और कमाई संभालें।|దుకాణం, ఆర్డర్లు, ఆదాయం నిర్వహించండి.
Choose how you’ll use LocalKart.|अपना खाता प्रकार चुनें।|ఖాతా రకాన్ని ఎంచుకోండి.
customer|ग्राहक|కస్టమర్
vendor|विक्रेता|విక్రేత
dashboard|डैशबोर्ड|డాష్‌బోర్డ్
analytics|विश्लेषण|విశ్లేషణ
products|उत्पाद|ఉత్పత్తులు
inventory|स्टॉक|స్టాక్
orders|ऑर्डर|ఆర్డర్లు
reviews|समीक्षाएँ|సమీక్షలు
store settings|दुकान सेटिंग्स|దుకాణం సెట్టింగులు
coupons|कूपन|కూపన్లు
returns|वापसी|రిటర్నులు
support|सहायता|సహాయం
settlements|निपटान|చెల్లింపులు
users|उपयोगकर्ता|వినియోగదారులు
customers|ग्राहक|కస్టమర్లు
vendors|विक्रेता|విక్రేతలు
categories|श्रेणियाँ|వర్గాలు
payments|भुगतान|చెల్లింపులు
commissions|कमीशन|కమీషన్లు
audit logs|ऑडिट लॉग|ఆడిట్ లాగ్‌లు
Local stores|स्थानीय दुकानें|స్థానిక దుకాణాలు
View product|उत्पाद देखें|వస్తువు చూడండి
Seller tools|विक्रेता साधन|విక్రేత సాధనాలు
Customer account|ग्राहक खाता|కస్టమర్ ఖాతా
Local marketplace|स्थानीय बाज़ार|స్థానిక మార్కెట్
Store management|दुकान प्रबंधन|దుకాణ నిర్వహణ
Product catalog|उत्पाद सूची|ఉత్పత్తుల జాబితా
Stock levels|स्टॉक स्तर|స్టాక్ స్థాయులు
Sales|बिक्री|అమ్మకాలు
Manage orders|ऑर्डर प्रबंधन|ఆర్డర్ల నిర్వహణ
Sales analytics|बिक्री विश्लेषण|అమ్మకాల విశ్లేషణ
Customer ratings|ग्राहक रेटिंग|కస్టమర్ రేటింగ్‌లు
Payout history|भुगतान इतिहास|చెల్లింపు చరిత్ర
Your business|आपका व्यवसाय|మీ వ్యాపారం
Store preferences|दुकान सेटिंग्स|దుకాణం సెట్టింగులు
Vendor help|विक्रेता सहायता|విక్రేత సహాయం
Wireless headphones|वायरलेस हेडफोन|వైర్‌లెస్ హెడ్‌ఫోన్లు
Wireless earbuds|वायरलेस ईयरबड्स|వైర్‌లెస్ ఇయర్‌బడ్స్
Wireless mouse|वायरलेस माउस|వైర్‌లెస్ మౌస్
Desk lamp|टेबल लैंप|టేబుల్ ల్యాంప్
Basketball|बास्केटबॉल|బాస్కెట్‌బాల్
Baseball cap|बेसबॉल टोपी|బేస్‌బాల్ టోపీ
Body lotion|बॉडी लोशन|బాడీ లోషన్
Ceramic bowl|चीनी मिट्टी की कटोरी|సిరామిక్ గిన్నె
Ceramic mug|सिरेमिक मग|సిరామిక్ మగ్
Citrus hand wash|सिट्रस हैंड वॉश|సిట్రస్ హ్యాండ్ వాష్
Cold brew coffee|कोल्ड ब्रू कॉफी|కోల్డ్ బ్రూ కాఫీ
Colour pencils|रंगीन पेंसिल|రంగు పెన్సిళ్లు
Cotton T-shirt|सूती टी-शर्ट|కాటన్ టీ షర్ట్
Daily planner|दैनिक प्लानर|రోజువారీ ప్లానర్
Dotted journal|डॉटेड डायरी|చుక్కల డైరీ
Everyday tote|टोट बैग|టోట్ బ్యాగ్
Face cream|फेस क्रीम|ఫేస్ క్రీమ్
Granola clusters|ग्रेनोला क्लस्टर्स|గ్రనోలా
Herbal green tea|हर्बल ग्रीन टी|హెర్బల్ గ్రీన్ టీ
Pocket speaker|पॉकेट स्पीकर|పాకెట్ స్పీకర్
Roasted almonds|भुने बादाम|వేపిన బాదం
Roasted coffee beans|भुनी कॉफी बीन्स|వేయించిన కాఫీ గింజలు
Shampoo|शैम्पू|షాంపూ
Sketchbook|स्केचबुक|స్కెచ్ బుక్
Trail bottle|पानी की बोतल|నీళ్ల సీసా
Wildflower honey|जंगली फूलों का शहद|అడవి పూల తేనె
Yoga mat|योग मैट|యోగా మ్యాట్
Unrated|बिना रेटिंग|రేటింగ్ లేదు
Min ₹|न्यूनतम ₹|కనిష్ఠం ₹
Max ₹|अधिकतम ₹|గరిష్ఠం ₹
Price drop|दाम घटे|ధర తగ్గింది
Zoom|बड़ा करें|పెద్దది చేయండి
Language|भाषा|భాష
Dark mode|डार्क मोड|చీకటి మోడ్
Light mode|लाइट मोड|వెలుగు మోడ్
Voice search|बोलकर खोजें|మాట్లాడి వెతకండి
Stop listening|सुनना बंद करें|వినడం ఆపు
Voice unavailable. Type your search instead.|आवाज़ उपलब्ध नहीं है। टाइप करके खोजें।|వాయిస్ అందుబాటులో లేదు. టైప్ చేసి వెతకండి.
Home|होम|హోమ్
Products|उत्पाद|ఉత్పత్తులు
Messages|संदेश|సందేశాలు
Message|संदेश|సందేశం
Chat with store|दुकान से बात करें|దుకాణంతో మాట్లాడండి
New chat message|नया संदेश|కొత్త సందేశం
Send|भेजें|పంపండి
Write a message|संदेश लिखें|సందేశం రాయండి
No messages yet|अभी कोई संदेश नहीं|ఇంకా సందేశాలు లేవు
Start a conversation|बातचीत शुरू करें|సంభాషణ ప్రారంభించండి
Choose a conversation|बातचीत चुनें|సంభాషణను ఎంచుకోండి
Earlier messages|पुराने संदेश|పాత సందేశాలు
Loading…|लोड हो रहा है…|లోడ్ అవుతోంది…
Close|बंद करें|మూసివేయండి
Set location|स्थान चुनें|ప్రాంతాన్ని ఎంచుకోండి
Current location|वर्तमान स्थान|ప్రస్తుత స్థానం
Shopping location|खरीदारी का स्थान|షాపింగ్ ప్రాంతం
Use my location|मेरा स्थान इस्तेमाल करें|నా స్థానాన్ని వాడండి
Clear location|स्थान हटाएँ|స్థానాన్ని తొలగించండి
Search products|उत्पाद खोजें|వస్తువులను వెతకండి
Search products, brands and stores|उत्पाद, ब्रांड और दुकानें खोजें|ఉత్పత్తులు, బ్రాండ్లు, దుకాణాలు వెతకండి
All products|सभी उत्पाद|అన్ని ఉత్పత్తులు
Stores|दुकानें|దుకాణాలు
Nearby stores|आसपास की दुकानें|సమీప దుకాణాలు
Explore stores|दुकानें देखें|దుకాణాలు చూడండి
All stores|सभी दुकानें|అన్ని దుకాణాలు
Account|खाता|ఖాతా
Orders|ऑर्डर|ఆర్డర్లు
Cart|कार्ट|కార్ట్
Wishlist|पसंदीदा|ఇష్టమైనవి
Shop by category|श्रेणी के अनुसार खरीदें|వర్గం వారీగా షాపింగ్
Explore products|उत्पाद देखें|ఉత్పత్తులు చూడండి
Local finds.|स्थानीय पसंद।|స్థానిక ఎంపికలు.
Better prices.|बेहतर दाम।|మంచి ధరలు.
Compare prices at local shops and choose pickup or delivery.|स्थानीय दुकानों के दाम मिलाएँ और पिकअप या डिलीवरी चुनें।|స్థానిక ధరలను పోల్చి పికప్ లేదా డెలివరీ ఎంచుకోండి.
Your neighbourhood|आपका मोहल्ला|మీ పరిసరాలు
Featured products|खास उत्पाद|ప్రత్యేక ఉత్పత్తులు
Best sellers|सबसे अधिक बिकने वाले|ఎక్కువగా అమ్ముడైనవి
Recommended for you|आपके लिए सुझाव|మీ కోసం సూచనలు
Based on your views, wishlist and cart|आपकी पसंद और कार्ट के आधार पर|మీరు చూసినవి, ఇష్టమైనవి, కార్ట్ ఆధారంగా
New arrivals|नए उत्पाद|కొత్త ఉత్పత్తులు
Special offers|खास ऑफ़र|ప్రత్యేక ఆఫర్లు
Recently viewed|हाल ही में देखे गए|ఇటీవల చూసినవి
Clear history|इतिहास हटाएँ|చరిత్ర తొలగించండి
Trending in local carts|स्थानीय लोकप्रिय उत्पाद|స్థానికంగా ప్రాచుర్యంలో ఉన్నవి
Related products|संबंधित उत्पाद|సంబంధిత ఉత్పత్తులు
View all|सभी देखें|అన్నీ చూడండి
Add to cart|कार्ट में डालें|కార్ట్‌లో చేర్చండి
Buy now|अभी खरीदें|ఇప్పుడే కొనండి
Out of stock|स्टॉक नहीं है|స్టాక్ లేదు
Outside delivery area|डिलीवरी क्षेत्र से बाहर|డెలివరీ పరిధి వెలుపల
Compare stores|दुकानें मिलाएँ|దుకాణాలు పోల్చండి
Compare prices|दाम मिलाएँ|ధరలు పోల్చండి
Pickup|पिकअप|పికప్
Delivery|डिलीवरी|డెలివరీ
Set location for delivery|डिलीवरी के लिए स्थान चुनें|డెలివరీ కోసం ప్రాంతం ఎంచుకోండి
Filters|फ़िल्टर|ఫిల్టర్లు
Clear|हटाएँ|తొలగించండి
All|सभी|అన్నీ
Category|श्रेणी|వర్గం
Brand|ब्रांड|బ్రాండ్
Store|दुकान|దుకాణం
Rating|रेटिंग|రేటింగ్
Distance|दूरी|దూరం
In stock|स्टॉक में|స్టాక్‌లో ఉంది
Mixed products|मिले-जुले उत्पाद|వివిధ ఉత్పత్తులు
Newest|नवीनतम|కొత్తవి
Price ↑|दाम ↑|ధర ↑
Price ↓|दाम ↓|ధర ↓
Most reviewed|सबसे अधिक समीक्षाएँ|అత్యధిక సమీక్షలు
Top rated|बेहतरीन रेटिंग|ఉత్తమ రేటింగ్
Biggest discount|सबसे अधिक छूट|అత్యధిక తగ్గింపు
Nearest|सबसे पास|అత్యంత సమీపం
Lowest price|सबसे कम दाम|అతి తక్కువ ధర
Books|किताबें|పుస్తకాలు
Electronics|इलेक्ट्रॉनिक्स|ఎలక్ట్రానిక్స్
Groceries|किराना|కిరాణా
Clothing|कपड़े|దుస్తులు
Sports|खेल|క్రీడలు
Home & kitchen|घर और रसोई|ఇల్లు మరియు వంటగది
Personal care|व्यक्तिगत देखभाल|వ్యక్తిగత సంరక్షణ
Stationery|स्टेशनरी|స్టేషనరీ
Your cart|आपका कार्ट|మీ కార్ట్
My wishlist|मेरी पसंद|నా ఇష్టమైనవి
Your cart is empty|कार्ट खाली है|మీ కార్ట్ ఖాళీగా ఉంది
Your wishlist is empty|पसंद की सूची खाली है|మీ ఇష్టాల జాబితా ఖాళీగా ఉంది
Saved to wishlist|पसंद में जोड़ा|ఇష్టాలలో చేర్చాం
Removed from wishlist|पसंद से हटाया|ఇష్టాల నుంచి తీసేశాం
Price alerts for saved listings|पसंदीदा उत्पादों के दाम घटने पर सूचना|ఇష్టమైన వస్తువుల ధర తగ్గితే నోటిఫికేషన్
Continue to checkout|चेकआउट करें|చెకౌట్‌కు వెళ్లండి
Checkout|चेकआउट|చెకౌట్
Subtotal|उपकुल|ఉపమొత్తం
Total|कुल|మొత్తం
Apply|लागू करें|వర్తింపజేయండి
Clear cart|कार्ट खाली करें|కార్ట్ ఖాళీ చేయండి
Coupon code|कूपन कोड|కూపన్ కోడ్
Delivery address|डिलीवरी पता|డెలివరీ చిరునామా
My orders|मेरे ऑर्डर|నా ఆర్డర్లు
Order tracking|ऑर्डर की स्थिति|ఆర్డర్ స్థితి
Confirmed|पुष्टि हुई|నిర్ధారించబడింది
Preparing|तैयारी जारी|సిద్ధమవుతోంది
Packed|पैक हो गया|ప్యాక్ చేశారు
Out for delivery|डिलीवरी के लिए निकला|డెలివరీకి బయలుదేరింది
Ready for pickup|पिकअप के लिए तैयार|పికప్‌కు సిద్ధం
Completed|पूरा हुआ|పూర్తయింది
Cancelled|रद्द हुआ|రద్దయింది
Upcoming|आगामी|తదుపరి
View details|विवरण देखें|వివరాలు చూడండి
Reserve & continue|आरक्षित करके आगे बढ़ें|రిజర్వ్ చేసి కొనసాగండి
Notifications|सूचनाएँ|నోటిఫికేషన్లు
Mark all as read|सभी को पढ़ा मानें|అన్నీ చదివినట్లు గుర్తించండి
No notifications yet.|कोई सूचना नहीं है।|ఇంకా నోటిఫికేషన్లు లేవు.
Mark as read|पढ़ा मानें|చదివినట్లు గుర్తించండి
Welcome back|फिर से स्वागत है|తిరిగి స్వాగతం
Sign in|साइन इन|సైన్ ఇన్
Sign in to your LocalKart account.|अपने LocalKart खाते में साइन इन करें।|మీ LocalKart ఖాతాలో సైన్ ఇన్ చేయండి.
Create an account|खाता बनाएँ|ఖాతా తెరవండి
Create your account|अपना खाता बनाएँ|మీ ఖాతా తెరవండి
Create account|खाता बनाएँ|ఖాతా తెరవండి
Forgot password?|पासवर्ड भूल गए?|పాస్‌వర్డ్ మర్చిపోయారా?
Password|पासवर्ड|పాస్‌వర్డ్
Shop LocalKart|खरीदारी करें|షాపింగ్ చేయండి
My profile|मेरी प्रोफ़ाइल|నా ప్రొఫైల్
Addresses|पते|చిరునామాలు
Security|सुरक्षा|భద్రత
Preferences|पसंद|ప్రాధాన్యతలు
Shopping activity|खरीदारी|కొనుగోలు వివరాలు
Profile saved.|प्रोफ़ाइल सहेजी गई।|ప్రొఫైల్ సేవ్ అయింది.
Address saved.|पता सहेजा गया।|చిరునామా సేవ్ అయింది.
Sign out|साइन आउट|సైన్ అవుట్
Support|सहायता|సహాయం
ACCOUNT SETTINGS|अकाउंट सेटिंग्स|ఖాతా సెట్టింగులు
Upload photo|फ़ोटो अपलोड करें|ఫోటో అప్‌లోడ్ చేయండి
Remove|हटाएँ|తొలగించండి
Full name|पूरा नाम|పూర్తి పేరు
Phone number|फ़ोन नंबर|ఫోన్ నంబర్
Gender|लिंग|లింగం
Email address|ईमेल पता|ఈమెయిల్ చిరునామా
Verified|सत्यापित|ధృవీకరించారు
Unverified|असत्यापित|ధృవీకరించలేదు
Change email|ईमेल बदलें|ఈమెయిల్ మార్చండి
New email|नया ईमेल|కొత్త ఈమెయిల్
Edit|संपादित करें|మార్చండి
Delete|हटाएँ|తొలగించండి
Edit address|पता बदलें|చిరునామా మార్చండి
Add address|पता जोड़ें|చిరునామా చేర్చండి
Save address|पता सहेजें|చిరునామా సేవ్ చేయండి
Save changes|बदलाव सहेजें|మార్పులు సేవ్ చేయండి
Cancel|रद्द करें|రద్దు చేయండి
Current password|वर्तमान पासवर्ड|ప్రస్తుత పాస్‌వర్డ్
New password|नया पासवर्ड|కొత్త పాస్‌వర్డ్
Confirm password|पुष्टि करें|పాస్‌వర్డ్ నిర్ధారించండి
Change password|पासवर्ड बदलें|పాస్‌వర్డ్ మార్చండి
Update password|पासवर्ड सहेजें|పాస్‌వర్డ్ సేవ్ చేయండి
Active sessions|सक्रिय सत्र|క్రియాశీల సెషన్లు
This device|यह डिवाइस|ఈ పరికరం
Other device|अन्य डिवाइस|ఇతర పరికరం
End session|सत्र बंद करें|సెషన్ ముగించండి
Settings language|सेटिंग्स की भाषा|భాష
Email notifications|ईमेल सूचनाएँ|ఈమెయిల్ నోటిఫికేషన్లు
Browse products|उत्पाद देखें|వస్తువులు చూడండి
Order history|ऑर्डर इतिहास|ఆర్డర్ చరిత్ర
Profile settings|प्रोफ़ाइल सेटिंग्स|ప్రొఫైల్ సెట్టింగులు
Customer help|ग्राहक सहायता|వినియోగదారుల సహాయం
Discover|खोजें|అన్వేషించండి
Purchases|खरीदारी|కొనుగోళ్లు
Your account|आपका खाता|మీ ఖాతా
Return an item|वापसी|వస్తువు తిరిగి ఇవ్వండి
Customer login|ग्राहक लॉगिन|కస్టమర్ లాగిన్
Vendor login|विक्रेता लॉगिन|విక్రేత లాగిన్
For customers|ग्राहकों के लिए|కస్టమర్ల కోసం
For vendors|विक्रेताओं के लिए|విక్రేతల కోసం
Join LocalKart|LocalKart से जुड़ें|LocalKartలో చేరండి
Register a store|दुकान पंजीकृत करें|దుకాణం నమోదు చేయండి
`
    .trim()
    .split("\n")
    .map((row) => {
      const [key, ...values] = row.split("|");
      return [key, values];
    }),
);
