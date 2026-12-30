"""Seed realistic Finance Pulse daily impact blogs (Pro-gated full analysis)."""

from datetime import date

from django.db import migrations


BLOGS = [
    {
        "slug": "food-inflation-alert-next-10-days",
        "title": "Food Inflation Alert: Vegetable & Grocery Prices Expected to Rise in Next 10 Days",
        "category": "Inflation",
        "impact_level": "high",
        "effective_date": date(2027, 1, 8),
        "source_name": "DhanSetu Macro Desk",
        "teaser": (
            "Seasonal supply pressure is expected to lift everyday vegetable, dal, and dining-out "
            "costs over the next 10 days. See how it impacts a typical monthly household budget."
        ),
        "body": (
            "Fresh mandi arrivals across key northern and southern hubs are slowing down ahead of "
            "seasonal weather shifts. Historically, a 6–10% uptick in tomato, onion, and leafy "
            "vegetable prices ripples into packaged foods and restaurant menu bills within 1–2 weeks.\n\n"
            "For an average household spending ₹12,000/month on groceries and dining, this can quietly "
            "add ₹800–₹1,400 to this month's outflow unless planned ahead."
        ),
        "wallet_impact": [
            "Fresh vegetables & staples may rise ~6–10% over the next 10 days.",
            "Restaurants often pass ingredient hikes plus GST onto final bills (extra ₹60–₹150 per outing).",
            "Families spending ₹12,000/mo on food should buffer ₹1,000–₹1,400 extra this month.",
        ],
        "action_tips": [
            "Stock up early on non-perishables (rice, dal, oil, spices) at current prices.",
            "Run the Lifestyle Spend Check before planning extra weekend dining out.",
            "Adjust your monthly Food budget category inside Personal Finance so cash flow stays realistic.",
        ],
    },
    {
        "slug": "gst-impact-on-dining-and-everyday-bills",
        "title": "How GST Changes Affect Your Restaurant Bills, Packaged Snacks & Subscriptions",
        "category": "Tax & GST",
        "impact_level": "high",
        "effective_date": date(2027, 1, 1),
        "source_name": "DhanSetu Policy Brief",
        "teaser": (
            "Understanding when you pay 5%, 12%, or 18% GST on dining, delivery apps, and SaaS tools "
            "can save thousands every year."
        ),
        "body": (
            "Many people overlook how indirect taxes quietly inflate recurring expenses. Standalone "
            "restaurants typically charge 5% GST without input tax credit, whereas hotel restaurants "
            "with higher room tariffs or certain packaged foods can attract 12%–18% GST.\n\n"
            "Online food delivery also layers platform fees and GST on delivery charges — turning a "
            "₹400 meal into ₹510+ before you notice."
        ),
        "wallet_impact": [
            "Every ₹1,000 spent on hotel dining / digital subscriptions carries ₹180 in GST at 18%.",
            "Delivery platform fees + GST add 18–28% above base restaurant menu prices.",
            "Frequent dining-out households can lose ₹18,000–₹25,000/year purely to hidden add-on charges.",
        ],
        "action_tips": [
            "Review last month's Food & Subscriptions CSV export inside DhanSetu.",
            "Batch or pause unused OTT/app subscriptions renewing at 18% GST.",
            "Use direct pickup or home-cooked meal plans for high-inflation weeks.",
        ],
    },
    {
        "slug": "rbi-repo-rate-floating-home-loan-check",
        "title": "RBI Policy Watch: What a 0.25%–0.50% Rate Shift Does to Your Floating Home Loan",
        "category": "RBI & Rates",
        "impact_level": "high",
        "effective_date": date(2027, 2, 5),
        "source_name": "DhanSetu Rates Desk",
        "teaser": (
            "Floating home loan EMIs linked to EBLR move whenever RBI shifts the repo rate. "
            "Here's how to check your exact EMI impact in 30 seconds."
        ),
        "body": (
            "External Benchmark Lending Rate (EBLR) loans pass RBI repo-rate changes through to "
            "borrowers every quarter. Even a seemingly small 0.50% hike on a ₹40 lakh, 20-year home "
            "loan raises the monthly EMI by roughly ₹1,280 — or adds over ₹3 lakh in lifetime interest.\n\n"
            "Conversely, if rates soften, keeping your old higher EMI voluntary can shave years off "
            "your tenure!"
        ),
        "wallet_impact": [
            "+0.50% rate on ₹40L / 20 yr home loan ≈ +₹1,280/month EMI (₹3L+ extra interest).",
            "Fixed-deposit returns usually adjust 3–6 months after lending rates.",
            "New borrowers should compare bank spreads, not just headline repo rates.",
        ],
        "action_tips": [
            "Open Loans → Schedule → Floating-Rate Shock Test inside DhanSetu to test ±1% swings.",
            "Set a Recurring Monthly tracker for your exact EMI count (e.g. 240 months).",
            "When rates drop, ask your bank for a tenure reduction rather than a tiny EMI cut.",
        ],
    },
    {
        "slug": "new-vs-old-tax-regime-fy-checklist",
        "title": "Income Tax Planning: New vs. Old Regime Quick Check Before Financial Year End",
        "category": "Tax & GST",
        "impact_level": "medium",
        "effective_date": date(2027, 3, 31),
        "source_name": "DhanSetu Tax Guide",
        "teaser": (
            "Don't leave tax savings on the table — compare deductions, HRA, 80C, and health insurance "
            "before March 31 locks in your slab."
        ),
        "body": (
            "Salaried employees often rush tax-saving investments in the last week of March. "
            "Comparing your annual take-home under the New Regime versus Old Regime depends mainly on "
            "your rent (HRA), Section 80C investments (EPF, PPF, ELSS), health insurance (80D), and "
            "home loan interest deduction (Section 24b).\n\n"
            "Use your exported yearly DhanSetu statement to see exact eligible contributions without guessing."
        ),
        "wallet_impact": [
            "Choosing the optimal regime commonly saves ₹12,000–₹45,000/year in taxes.",
            "Last-minute locked investments can strain March–April cash flow.",
            "Medical insurance (80D) gives both tax deduction and emergency protection.",
        ],
        "action_tips": [
            "Switch Overview to 'Yearly' to verify total income, bonus, and savings so far.",
            "Export your Transactions PDF/CSV for your CA or ITR filing.",
            "Automate monthly SIP/PPF contributions instead of year-end lump sums.",
        ],
    },
    {
        "slug": "fuel-transport-cost-household-buffer",
        "title": "Fuel & Commute Cost Trends: Smart Buffers for Monthly Travel Budgets",
        "category": "Food & Living",
        "impact_level": "info",
        "effective_date": date(2027, 1, 15),
        "source_name": "DhanSetu Macro Desk",
        "teaser": (
            "Global crude moves affect petrol, cab fares, and freight-linked grocery prices within weeks. "
            "Build a calm buffer into your Transport budget."
        ),
        "body": (
            "Fuel expenses affect households twice: directly at the petrol pump or cab checkout, and "
            "indirectly through higher logistics charges on milk, vegetables, and online deliveries.\n\n"
            "Keeping a rolling 5–10% buffer in your Transport and Bills categories ensures small weekly "
            "price swings never trigger credit-card debt."
        ),
        "wallet_impact": [
            "A ₹5/L petrol change impacts daily two-wheeler/car commuters by ₹250–₹900/month.",
            "App-cab surge pricing multiplies transport spend during peak rain/traffic windows.",
        ],
        "action_tips": [
            "Track fuel/metro/cab expenses under the 'transport' category to spot leaks.",
            "Keep at least 1 month of essential living expenses in an Emergency Fund asset.",
        ],
    },
]


def seed_blogs(apps, schema_editor):
    FinanceBlogPost = apps.get_model("blogs", "FinanceBlogPost")
    for b in BLOGS:
        FinanceBlogPost.objects.update_or_create(
            slug=b["slug"],
            defaults={**b, "is_pro_only": True, "is_published": True},
        )


def unseed_blogs(apps, schema_editor):
    FinanceBlogPost = apps.get_model("blogs", "FinanceBlogPost")
    FinanceBlogPost.objects.filter(slug__in=[b["slug"] for b in BLOGS]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("blogs", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_blogs, unseed_blogs),
    ]
