# Story spec for 11-16 Dec 2026 («مهرة»), owner's content strategy (8 Dec): ONE story a day, 4-5 frames:
# hook (real party) · detail · real mum's words · a written question to reply to · WhatsApp keyword.
# Photos: unused real setups (keys into photos_2026-12-11_16.json). Quotes: real inbound WhatsApp messages, no names.
import json, os

P = json.load(open(os.path.join(os.path.dirname(__file__), "photos_2026-12-11_16.json"), encoding="utf-8"))
CREDIT = "من رسالة عميلة على الواتساب"


def S(kind, key, **kw):
    kw.update(kind=kind, photo=P[key])
    return kw


def ask(key, theme):
    return S("cta", key, title="ردي على الستوري\nإذا تبين الأسعار", sub="ونطرش لج الباقات\nعلى طول")


DAYS = {
    "2026-12-11": [  # Retro Mickey in the garden (our best reel: empty garden -> party)
        S("hook", "n4", title="حديقة البيت…\nصارت حفلة ميكي", chips=["حفلة ميكي"]),
        S("photo", "n3", label="ميكي", title="أصفر وأزرق\nلين آخر صحن"),
        S("quote", "n2", title="مهتمة بأدق التفاصيل\nشكرا من القلب", credit=CREDIT),
        ask("n5", "ميكي"),
        S("final", "n0", title="تبين حفلة ميكي؟", keyword="ميكي"),
    ],
    "2026-12-12": [  # Jungle
        S("hook", "n8", title="حفلة الغابة\nفي حديقة بيتج", chips=["حفلة الغابة"]),
        S("photo", "n9", label="غابة", title="طاولات بالثيم\nوقبعات لكل طفل"),
        S("quote", "n10", title="مشكورين وما قصرتو\nاستانسو اليهال وايد", credit=CREDIT),
        ask("n6", "الغابة"),
        S("final", "n11", title="تبين حفلة غابة؟", keyword="غابة"),
    ],
    "2026-12-13": [  # Boys: space + Mario
        S("hook", "n29", title="ولدج يحلم\nيطير للفضاء؟", chips=["حفلة الفضاء"]),
        S("photo", "n30", label="فضاء", title="رواد فضاء\nيستقبلون الضيوف"),
        S("quote", "n31", title="والله ما قصرتوا\nاستأنسوا اليهال", credit=CREDIT),
        S("photo", "n14", label="ماريو", title="ولا تبيها\nحفلة ماريو؟"),
        S("final", "n15", title="تبين حفلة لولدج؟", keyword="فضاء"),
    ],
    "2026-12-14": [  # Winter break starts: spa for girls
        S("hook", "n19", title="عطلة الشتا…\nوبنتج تبي دلع", chips=["حفلة السبا"]),
        S("photo", "n21", label="سبا", title="فريقنا\nيدلع البنات"),
        S("quote", "n20", title="الترتيب روعه\nوالشغل نظيف\nكل شي كان يجنن", credit=CREDIT),
        ask("n17", "السبا"),
        S("final", "n22", title="تبين حفلة سبا؟", keyword="سبا"),
    ],
    "2026-12-15": [  # Stitch
        S("hook", "n36", title="بنتج تحب\nستيتش؟", chips=["حفلة ستيتش"]),
        S("photo", "n34", label="ستيتش", title="بوبكورن وغزل بنات\nبالثيم"),
        S("quote", "n35", title="العيد ميلاد\nكان روعة", credit=CREDIT),
        ask("n39", "ستيتش"),
        S("final", "n38", title="تبين حفلة ستيتش؟", keyword="ستيتش"),
    ],
    "2026-12-16": [  # Little ones: Cocomelon
        S("hook", "n27", title="حفلة أول سنة\nلطفلج الصغير", chips=["كوكوميلون"]),
        S("photo", "n28", label="كوكوميلون", title="ألوان ناعمة\nوقوس قزح"),
        ask("n37", "الصغار"),
        S("final", "n40", title="تبين حفلة لطفلج؟", keyword="حفلة"),
    ],
}
