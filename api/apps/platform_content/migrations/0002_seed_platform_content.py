"""Seed DB-driven Release Notes, About DhanSetu, Terms & Conditions, FAQs,
and initial multi-language ContentTranslation rows (hi, te, ta, es).
"""

from datetime import date

from django.db import migrations


RELEASE_NOTES = [
    {
        "version": "v1.5.0",
        "title": "Mobile-First Platform Suite & Hybrid i18n",
        "summary": (
            "Brings native app-style discovery, transparency, and instant language switching "
            "backed directly by PostgreSQL."
        ),
        "released_at": date(2026, 12, 29),
        "is_latest": True,
        "sort_order": 1,
        "changes": [
            {"type": "new", "text": "Global Search (Ctrl+K) across FAQs, Release Notes, pages, transactions, loans, reminders, and quick actions with target highlighting."},
            {"type": "new", "text": "Hybrid multi-language i18n (English, Hindi, Telugu, Tamil, Spanish) combining instant JSON bundles with cached DB translations."},
            {"type": "new", "text": "DB-driven Release Notes accordion, About DhanSetu (Partnered by Yukti Genesis), Terms & Conditions with acceptance tracking, and searchable FAQs."},
            {"type": "improved", "text": "Mobile drawer, profile menu, and settings shortcuts redesigned to feel like a native mobile finance app."},
        ],
    },
    {
        "version": "v1.4.0",
        "title": "AI Financial Assistant & Beta Readiness",
        "summary": (
            "Engine-first live AI assistant powered by Gemini with privacy guardrails, plus "
            "exports, receipts, signup OTP, and multi-currency preferences."
        ),
        "released_at": date(2026, 12, 26),
        "is_latest": False,
        "sort_order": 2,
        "changes": [
            {"type": "new", "text": "Live DhanSetu AI Assistant with engine-first routing, chain-of-thought step UI, typing transition, and Gemini fallback."},
            {"type": "new", "text": "Encrypted receipt photo attachments on transactions, plus CSV & PDF exports across all finance views."},
            {"type": "new", "text": "Email OTP verification during signup, soft-delete account with auto-recovery on sign-in, and automated 1-day/overdue reminder emails."},
            {"type": "new", "text": "Multi-currency (INR, USD, EUR, GBP, AED, SGD, CAD, AUD) and timezone preferences in Account Settings."},
            {"type": "security", "text": "PII redaction, Fernet encryption for AI prompts & receipts, and per-user rate limits."},
        ],
    },
    {
        "version": "v1.3.0",
        "title": "Redesigned Overview & Lifestyle Spend Check",
        "summary": (
            "Clear separation of monthly/yearly cash flow vs. all-time net worth, interactive "
            "spend simulator, and dedicated twilight login experience."
        ),
        "released_at": date(2026, 12, 20),
        "is_latest": False,
        "sort_order": 3,
        "changes": [
            {"type": "new", "text": "Header Lifestyle Spend Check simulator to test purchases before spending."},
            {"type": "new", "text": "Draggable floating calculator accessible from any page."},
            {"type": "improved", "text": "Overview redesigned with Monthly/Yearly toggle, priority KPI strip, 1-line equation bar, and dedicated Net Worth section."},
            {"type": "improved", "text": "Dedicated twilight glass login & register theme with smooth animated backdrop."},
            {"type": "fixed", "text": "Mobile sidebar drawer overlay and fixed header scroll-lock stability."},
        ],
    },
    {
        "version": "v1.2.0",
        "title": "Smart Loans, Reminders & Multi-Device Sync",
        "summary": (
            "Supports floating/standard bank loans, self or recipient reminders, unsaved-change "
            "protection, and active-tab multi-device sync."
        ),
        "released_at": date(2026, 12, 10),
        "is_latest": False,
        "sort_order": 4,
        "changes": [
            {"type": "new", "text": "Fixed & floating interest loan tracking with bank details, monthly/annual/daily schedules, and optional repayment plans."},
            {"type": "new", "text": "Active-tab multi-device live sync so changes reflect across open devices automatically."},
            {"type": "new", "text": "Global unsaved-changes confirmation guard when navigating back from modified forms."},
            {"type": "improved", "text": "Sticky vertical 3-dot action menus with tooltips and comma-formatted money inputs."},
            {"type": "security", "text": "Google Sign-In with automatic Google profile photo sync and session revocation across devices."},
        ],
    },
    {
        "version": "v1.0.0",
        "title": "Initial DhanSetu Beta Launch",
        "summary": "Foundational personal finance, lending/recovery ledger, KYC, and security platform.",
        "released_at": date(2026, 11, 25),
        "is_latest": False,
        "sort_order": 5,
        "changes": [
            {"type": "new", "text": "Personal Finance tracker, Transactions ledger, Loans & Recovery workflows, Community & Groups."},
            {"type": "new", "text": "Profile & KYC verification with encrypted PAN, Aadhaar, and address fields."},
            {"type": "security", "text": "CSRF-protected sessions, encrypted sensitive fields at rest, and Light/Dark theme support."},
        ],
    },
]


INFO_SECTIONS = [
    {
        "section_key": "about",
        "version": "1.0",
        "title": "About DhanSetu",
        "subtitle": "Your money. Your trust. Your control. Built for everyday financial clarity and responsible lending.",
        "effective_date": date(2026, 12, 29),
        "sections": [
            {
                "heading": "Who We Are",
                "body": (
                    "DhanSetu is a unified personal finance, loan tracking, and recovery management workspace "
                    "designed to help individuals and families see their complete financial picture clearly — "
                    "monthly cash flow, extra income, recurring commitments, borrowed/lent loans, and reminders "
                    "in one calm, secure place."
                ),
                "highlight": False,
            },
            {
                "heading": "What Makes DhanSetu Different",
                "body": (
                    "Unlike cluttered spreadsheet tools, DhanSetu separates recurring monthly/yearly cash flow "
                    "from your all-time net worth, protects sensitive identity and receipt records with encryption, "
                    "and provides practical decision helpers like the Lifestyle Spend Check simulator, floating "
                    "calculator, and engine-first AI financial assistant."
                ),
                "highlight": False,
            },
            {
                "heading": "Our Mission",
                "body": (
                    "To make everyday money decisions transparent, stress-free, and accessible across languages "
                    "and devices — preparing a strong, trustworthy foundation for both web and upcoming mobile apps."
                ),
                "highlight": True,
            },
            {
                "heading": "Beta Stage & Feedback",
                "body": (
                    "DhanSetu is currently in active beta. Paid automatic WhatsApp reminders, DigiLocker integrations, "
                    "and expanded mobile apps are planned roadmap milestones. Your anonymous feedback directly shapes "
                    "what we build next."
                ),
                "highlight": False,
            },
        ],
        "metadata": {
            "app_name": "DhanSetu",
            "app_version": "v1.5.0 Beta",
            "partner_label": "Partnered by",
            "partner_name": "Yukti Genesis",
            "partner_url": "https://yuktigenesis.com/",
            "partner_tagline": "Technology & innovation partner powering DhanSetu's platform engineering.",
            "support_email": "dhansetuofficialyukti@gmail.com",
            "highlights": [
                {"icon": "₹", "label": "Cash Flow & Net Worth", "value": "Clear monthly vs. all-time view"},
                {"icon": "🛡", "label": "Privacy First", "value": "Fernet encryption at rest"},
                {"icon": "🤖", "label": "Engine + AI", "value": "Live Gemini with safe guardrails"},
                {"icon": "🌐", "label": "Multi-Language", "value": "5 languages via hybrid i18n"},
            ],
        },
    },
    {
        "section_key": "terms",
        "version": "1.0",
        "title": "Terms & Conditions",
        "subtitle": "Please review how DhanSetu works, our security commitments, and your responsibilities while using the platform.",
        "effective_date": date(2026, 12, 29),
        "sections": [
            {
                "heading": "1. Platform Purpose & Beta Status",
                "body": (
                    "DhanSetu is provided as a personal finance tracking, loan recordkeeping, and reminder "
                    "coordination tool. During the beta phase, features may evolve, be improved, or occasionally "
                    "experience brief service maintenance."
                ),
                "highlight": False,
            },
            {
                "heading": "2. Account Accuracy & Acceptable Use",
                "body": (
                    "You agree to maintain accurate contact information, keep your login credentials and device "
                    "sessions confidential, and avoid unlawful, abusive, or fraudulent entries. You may review "
                    "and revoke active device sessions anytime from Account Preferences."
                ),
                "highlight": False,
            },
            {
                "heading": "3. Security, Privacy & Support Commitment",
                "body": (
                    "We take reasonable technical and organizational measures — including HTTPS transport, "
                    "CSRF protection, password hashing, masked identifiers, and Fernet encryption for sensitive "
                    "fields (PAN, Aadhaar, addresses, receipt images, and AI prompts) — to safeguard your data. "
                    "Our team is here to support you if you spot suspicious activity or need help."
                ),
                "highlight": False,
            },
            {
                "heading": "4. Financial, Tax & AI Assistant Disclaimer",
                "body": (
                    "Calculations, charts, Lifestyle Spend Check verdicts, loan projections, and AI assistant "
                    "responses are informational estimates only. They do not constitute licensed financial, legal, "
                    "investment, or tax advice. Always verify critical terms (especially floating bank interest "
                    "rates, EMIs, and legal agreements) with your bank or qualified advisor."
                ),
                "highlight": False,
            },
            {
                "heading": "5. Third-Party Services & Reminders",
                "body": (
                    "Optional features rely on third-party providers (such as Google Sign-In, email delivery "
                    "providers, Gemini AI, or manual WhatsApp link launch). Delivery timing and availability "
                    "depend on those networks and your recipient details."
                ),
                "highlight": False,
            },
            {
                "heading": "6. Shared Responsibility & Acceptance of Risk",
                "body": (
                    "While DhanSetu actively supports your security and provides guardrails to protect your "
                    "records, no online platform can guarantee zero risk against network failures, compromised "
                    "user devices, inaccurate manual inputs, or external lender/borrower disputes. By continuing "
                    "to use DhanSetu, you acknowledge and accept personal responsibility for the financial "
                    "decisions you take, the accuracy of data you enter, and safeguarding your account access."
                ),
                "highlight": True,
            },
        ],
        "metadata": {
            "partner_name": "Yukti Genesis",
            "partner_url": "https://yuktigenesis.com/",
            "requires_acceptance": True,
            "support_email": "dhansetuofficialyukti@gmail.com",
        },
    },
]


FAQ_ITEMS = [
    {
        "slug": "getting-started-overview",
        "category": "Getting Started",
        "icon": "⌂",
        "sort_order": 1,
        "keywords": "overview monthly yearly net worth income cashflow start",
        "question": "How does DhanSetu calculate Monthly cash flow vs. Net Worth?",
        "answer": (
            "Your Overview keeps recurring Monthly or Yearly cash flow (regular take-home pay + extra income "
            "− recorded expenses) completely separate from your all-time Net Worth snapshot (savings, investments, "
            "lent receivables minus borrowed loans). Use the Monthly / Yearly toggle at the top of Overview."
        ),
    },
    {
        "slug": "monthly-income-profile",
        "category": "Getting Started",
        "icon": "₹",
        "sort_order": 2,
        "keywords": "salary income bonus promotion extra monthly pay profile",
        "question": "Why does my monthly income repeat automatically each month?",
        "answer": (
            "Once you set your Monthly take-home pay inside Account Preferences, DhanSetu carries it forward "
            "each month automatically so you don't have to re-enter salary every time. For one-time bonuses or "
            "side earnings, use '+ Add extra income'. If you get a hike, update your profile monthly pay."
        ),
    },
    {
        "slug": "lifestyle-spend-check",
        "category": "Getting Started",
        "icon": "🧮",
        "sort_order": 3,
        "keywords": "lifestyle simulator spend check buy calculator header",
        "question": "What is the Lifestyle Spend Check button in the header?",
        "answer": (
            "Lifestyle Spend Check is a real-time 'before you spend' simulator. Enter your earnings, what you "
            "already spent, any extra income, and a planned purchase to immediately see how much remains and "
            "whether the purchase is Safe, Caution, or Risky."
        ),
    },
    {
        "slug": "floating-calculator",
        "category": "Getting Started",
        "icon": "⌨",
        "sort_order": 4,
        "keywords": "calculator drag move button overlap",
        "question": "Can I move the floating calculator button if it covers something?",
        "answer": (
            "Yes! Drag and drop the circular calculator button anywhere on the screen. Its position stays "
            "where you drop it during your session and resets cleanly back to bottom-left after refresh."
        ),
    },
    {
        "slug": "data-security-encryption",
        "category": "Security & Privacy",
        "icon": "🛡",
        "sort_order": 5,
        "keywords": "security privacy encrypt pan aadhaar receipt photo safe",
        "question": "How is my personal and financial data protected?",
        "answer": (
            "Sensitive details including PAN, Aadhaar numbers, residential addresses, uploaded receipt images, "
            "and AI assistant prompts are encrypted at rest using Fernet symmetric encryption. Passwords are "
            "hashed securely and all state-changing requests are CSRF protected."
        ),
    },
    {
        "slug": "active-sessions-signout",
        "category": "Security & Privacy",
        "icon": "📱",
        "sort_order": 6,
        "keywords": "device session logout sign out revoke other device",
        "question": "How do I sign out a lost or shared device?",
        "answer": (
            "Open Account Preferences → Active Devices to see every signed-in browser or phone and revoke any "
            "session immediately. That device will see a clear 'session ended / signed out from another device' message."
        ),
    },
    {
        "slug": "google-set-password",
        "category": "Account",
        "icon": "🔑",
        "sort_order": 7,
        "keywords": "google password set current forgot otp login",
        "question": "I signed up with Google — how do I add a password later?",
        "answer": (
            "Go to Account Preferences → Set a password. When no password exists yet, DhanSetu hides the "
            "'Current password' field and asks only for New password and Confirm new password. You can also "
            "use Forgot Password on the login screen via email OTP anytime."
        ),
    },
    {
        "slug": "delete-recover-account",
        "category": "Account",
        "icon": "♻",
        "sort_order": 8,
        "keywords": "delete disable account recover restore data",
        "question": "What happens if I click Delete account?",
        "answer": (
            "Deleting your account safely disables it and signs out all devices without permanently destroying "
            "your ledger. If you change your mind later, simply sign back in with the same account and DhanSetu "
            "automatically restores your profile and shows a recovery confirmation."
        ),
    },
    {
        "slug": "multi-currency-language",
        "category": "Account",
        "icon": "🌐",
        "sort_order": 9,
        "keywords": "language hindi telugu tamil spanish currency timezone i18n translate",
        "question": "How do language switching, currency, and timezone work?",
        "answer": (
            "Choose your preferred language (English, Hindi, Telugu, Tamil, Spanish) from the Profile menu or "
            "Account Preferences. Common UI labels switch instantaneously from local JSON packs while dynamic "
            "database content loads cached DB translations. Currency and timezone preferences apply across pages."
        ),
    },
    {
        "slug": "loans-direction-floating",
        "category": "Loans & EMIs",
        "icon": "▤",
        "sort_order": 10,
        "keywords": "loan bank home car borrowed lent floating standard interest emi",
        "question": "How are borrowed bank loans vs. lent money calculated?",
        "answer": (
            "When adding a loan, pick whether you Borrowed (you owe) or Lent (owed to you). Borrowed bank loans "
            "count as liabilities subtracted from your Net Worth, while lent loans count as receivables. You can "
            "record bank names, loan categories, Fixed or Floating interest rates, and optional monthly repayments."
        ),
    },
    {
        "slug": "edit-transactions-audit",
        "category": "Transactions",
        "icon": "✎",
        "sort_order": 11,
        "keywords": "edit transaction receipt upload export csv pdf audit change",
        "question": "Can I edit a transaction, attach a receipt, or export my data?",
        "answer": (
            "Yes. Click the 3-dot sticky action menu on any row to edit with a change reason (keeping a clean "
            "history), attach an encrypted receipt photo (JPEG/PNG/WebP), or use the Export buttons on any finance "
            "page to download CSV or formatted PDF reports."
        ),
    },
    {
        "slug": "reminders-email-whatsapp",
        "category": "Reminders",
        "icon": "◷",
        "sort_order": 12,
        "keywords": "reminder email whatsapp automatic overdue self other",
        "question": "Can I set reminders for myself, and how does WhatsApp mode work?",
        "answer": (
            "Yes! Choose 'For me' to automatically use your registered email, or 'For someone else' to enter "
            "another recipient. Automated email reminders fire 1 day before due dates and for overdue items. "
            "WhatsApp currently opens a pre-filled safe link; automatic WhatsApp API sending is planned for a future paid tier."
        ),
    },
    {
        "slug": "ai-assistant-privacy",
        "category": "AI Assistant",
        "icon": "✨",
        "sort_order": 13,
        "keywords": "ai assistant gemini llm privacy fallback limit",
        "question": "Does the AI Assistant send all my questions to an LLM?",
        "answer": (
            "No. DhanSetu uses an engine-first architecture: straightforward queries about your own balances, "
            "loans, or spending are answered instantly by our internal live engine. Complex advisory or open-ended "
            "questions consult Gemini with PII redaction, rate limits, and guaranteed engine fallback if unreachable."
        ),
    },
    {
        "slug": "global-search-tips",
        "category": "Getting Started",
        "icon": "⌕",
        "sort_order": 14,
        "keywords": "search ctrl+k shortcut find logout about terms faq",
        "question": "How does Global Search work?",
        "answer": (
            "Click the magnifying glass in the header or press Ctrl+K (Cmd+K on Mac) to search across pages, "
            "quick actions (like Sign out, Dark mode, Calculator), FAQs, Release Notes, About/Terms, and your "
            "own transactions, loans, and reminders. Selecting an action highlights it directly on screen."
        ),
    },
]


SEED_TRANSLATIONS = [
    # Release Note v1.5.0
    ("release_note", "v1.5.0", "title", "hi", "मोबाइल-फर्स्ट प्लेटफ़ॉर्म सुइट और हाइब्रिड भाषा समर्थन"),
    ("release_note", "v1.5.0", "title", "te", "మొబైల్-ఫస్ట్ ప్లాట్‌ఫారమ్ మరియు హైబ్రిడ్ భాషా మార్పిడి"),
    ("release_note", "v1.5.0", "title", "ta", "மொபைல்-முதல் தளம் & உடனடி மொழி மாற்றம்"),
    ("release_note", "v1.5.0", "title", "es", "Suite de plataforma móvil e i18n híbrido"),
    # About DhanSetu
    ("app_info", "about", "title", "hi", "DhanSetu के बारे में"),
    ("app_info", "about", "subtitle", "hi", "आपका पैसा। आपका विश्वास। आपका नियंत्रण। हर दिन की वित्तीय स्पष्टता के लिए बनाया गया।"),
    ("app_info", "about", "title", "te", "DhanSetu గురించి"),
    ("app_info", "about", "subtitle", "te", "మీ డబ్బు. మీ నమ్మకం. మీ నియంత్రణ. రోజువారీ ఆర్థిక స్పష్టత కోసం రూపొందించబడింది."),
    ("app_info", "about", "title", "ta", "DhanSetu பற்றி"),
    ("app_info", "about", "subtitle", "ta", "உங்கள் பணம். உங்கள் நம்பிக்கை. உங்கள் கட்டுப்பாடு."),
    ("app_info", "about", "title", "es", "Acerca de DhanSetu"),
    ("app_info", "about", "subtitle", "es", "Tu dinero. Tu confianza. Tu control. Creado para la claridad financiera diaria."),
    # Terms & Conditions
    ("app_info", "terms", "title", "hi", "नियम और शर्तें"),
    ("app_info", "terms", "subtitle", "hi", "कृपया DhanSetu के नियम, सुरक्षा उपाय और अपनी ज़िम्मेदारियाँ देखें।"),
    ("app_info", "terms", "title", "te", "నిబంధనలు మరియు షరతులు"),
    ("app_info", "terms", "subtitle", "te", "DhanSetu వినియోగ నియమాలు, భద్రత మరియు మీ బాధ్యతలను సమీక్షించండి."),
    ("app_info", "terms", "title", "ta", "விதிமுறைகள் மற்றும் நிபந்தனைகள்"),
    ("app_info", "terms", "subtitle", "ta", "DhanSetu விதிகள், பாதுகாப்பு மற்றும் உங்கள் பொறுப்புகளைப் பார்க்கவும்."),
    ("app_info", "terms", "title", "es", "Términos y Condiciones"),
    ("app_info", "terms", "subtitle", "es", "Revisa las reglas de DhanSetu, nuestras medidas de seguridad y tu responsabilidad."),
    # Core FAQs (sample translations for instant hybrid switching)
    ("faq", "getting-started-overview", "question", "hi", "DhanSetu मासिक कैश फ़्लो बनाम नेट वर्थ की गणना कैसे करता है?"),
    ("faq", "getting-started-overview", "answer", "hi", "आपका Overview मासिक/वार्षिक कैश फ़्लो (नियमित आय + अतिरिक्त आय − खर्च) को कुल नेट वर्थ (बचत, निवेश, दिए गए लोन − लिए गए लोन) से अलग रखता है।"),
    ("faq", "data-security-encryption", "question", "hi", "मेरा व्यक्तिगत और वित्तीय डेटा कैसे सुरक्षित है?"),
    ("faq", "data-security-encryption", "answer", "hi", "PAN, Aadhaar, पता, रसीद फोटो और AI प्रॉम्प्ट Fernet एन्क्रिप्शन द्वारा सुरक्षित हैं।"),
    ("faq", "multi-currency-language", "question", "hi", "भाषा बदलना, मुद्रा और समय क्षेत्र कैसे काम करते हैं?"),
    ("faq", "multi-currency-language", "answer", "hi", "प्रोफ़ाइल मेनू या सेटिंग्स से भाषा चुनें — सामान्य लेबल तुरंत JSON से और डायनामिक डेटा DB अनुवाद से लोड होते हैं।"),
    ("faq", "global-search-tips", "question", "hi", "ग्लोबल सर्च (Ctrl+K) कैसे काम करता है?"),
    ("faq", "global-search-tips", "answer", "hi", "हेडर में सर्च आइकन पर क्लिक करें या Ctrl+K दबाकर FAQ, रिलीज़ नोट्स, ट्रांज़ैक्शन, लोन और क्विक एक्शन खोजें।"),
    ("faq", "getting-started-overview", "question", "te", "DhanSetu నెలవారీ క్యాష్ ఫ్లో మరియు నెట్ వర్త్‌ను ఎలా లెక్కిస్తుంది?"),
    ("faq", "data-security-encryption", "question", "te", "నా వ్యక్తిగత మరియు ఆర్థిక డేటా ఎలా సురక్షితంగా ఉంటుంది?"),
    ("faq", "global-search-tips", "question", "te", "గ్లోబల్ సెర్చ్ (Ctrl+K) ఎలా పనిచేస్తుంది?"),
    ("faq", "getting-started-overview", "question", "ta", "DhanSetu மாதாந்திர பணப்புழக்கம் மற்றும் நிகர மதிப்பை எவ்வாறு கணக்கிடுகிறது?"),
    ("faq", "data-security-encryption", "question", "ta", "எனது தனிப்பட்ட மற்றும் நிதித் தரவு எவ்வாறு பாதுகாக்கப்படுகிறது?"),
    ("faq", "getting-started-overview", "question", "es", "¿Cómo calcula DhanSetu el flujo mensual frente al patrimonio neto?"),
    ("faq", "data-security-encryption", "question", "es", "¿Cómo se protegen mis datos personales y financieros?"),
    ("faq", "global-search-tips", "question", "es", "¿Cómo funciona la búsqueda global (Ctrl+K)?"),
]


def seed_platform_content(apps, schema_editor):
    ReleaseNote = apps.get_model("platform_content", "ReleaseNote")
    AppInfoSection = apps.get_model("platform_content", "AppInfoSection")
    FaqItem = apps.get_model("platform_content", "FaqItem")
    ContentTranslation = apps.get_model("platform_content", "ContentTranslation")

    for note in RELEASE_NOTES:
        ReleaseNote.objects.update_or_create(
            version=note["version"],
            defaults={
                "title": note["title"],
                "summary": note["summary"],
                "released_at": note["released_at"],
                "is_latest": note["is_latest"],
                "is_published": True,
                "sort_order": note["sort_order"],
                "changes": note["changes"],
            },
        )

    for info in INFO_SECTIONS:
        AppInfoSection.objects.update_or_create(
            section_key=info["section_key"],
            defaults={
                "version": info["version"],
                "title": info["title"],
                "subtitle": info["subtitle"],
                "sections": info["sections"],
                "metadata": info["metadata"],
                "effective_date": info["effective_date"],
                "is_published": True,
            },
        )

    for faq in FAQ_ITEMS:
        FaqItem.objects.update_or_create(
            slug=faq["slug"],
            defaults={
                "category": faq["category"],
                "icon": faq["icon"],
                "sort_order": faq["sort_order"],
                "keywords": faq["keywords"],
                "question": faq["question"],
                "answer": faq["answer"],
                "is_published": True,
            },
        )

    for entity_type, entity_id, field_name, lang, translated in SEED_TRANSLATIONS:
        ContentTranslation.objects.update_or_create(
            entity_type=entity_type,
            entity_id=entity_id,
            field_name=field_name,
            language_code=lang,
            defaults={
                "source_language": "en",
                "source_text": "",
                "translated_text": translated,
                "provider": "seed",
            },
        )


def unseed_platform_content(apps, schema_editor):
    ReleaseNote = apps.get_model("platform_content", "ReleaseNote")
    AppInfoSection = apps.get_model("platform_content", "AppInfoSection")
    FaqItem = apps.get_model("platform_content", "FaqItem")
    ContentTranslation = apps.get_model("platform_content", "ContentTranslation")

    ReleaseNote.objects.filter(version__in=[r["version"] for r in RELEASE_NOTES]).delete()
    AppInfoSection.objects.filter(section_key__in=[i["section_key"] for i in INFO_SECTIONS]).delete()
    FaqItem.objects.filter(slug__in=[f["slug"] for f in FAQ_ITEMS]).delete()
    ContentTranslation.objects.filter(provider="seed").delete()


class Migration(migrations.Migration):
    dependencies = [
        ("platform_content", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_platform_content, unseed_platform_content),
    ]
