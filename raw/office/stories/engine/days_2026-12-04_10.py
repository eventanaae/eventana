# Story spec for 4-10 Dec 2026 («مهرة»). Photos are keys into photos_2026-12-04_10.json.
# Customer quotes are real inbound WhatsApp messages on 0777 (dates in plan-2026-12-04_10.md), trimmed, no names.
# Package facts from the packages table (capacity, hours); no prices, no grids.
import json, os

P = json.load(open(os.path.join(os.path.dirname(__file__), "photos_2026-12-04_10.json"), encoding="utf-8"))
CREDIT = "من رسالة عميلة على الواتساب"


def S(kind, key, **kw):
    kw.update(kind=kind, photo=P[key])
    return kw


def pkg(key, name, extra):
    return S("package", key, title=name, lines=["حتى 40 طفل", "4 ساعات فرحة", extra], sub="التفاصيل كاملة في الستوري الجاي")


DAYS = {
    "2026-12-04": [  # K-Pop Demon Hunters (3 December bookings) + Hello Kitty + Barbie
        S("hook", "g1-2", title="بنتج تبي\nحفلة كيبوب؟", chips=["الثيم اللي الكل يطلبه هالشهر"]),
        S("photo", "g1-1", label="كيبوب", title="طاولات بالثيم\nلين آخر تفصيل"),
        S("photo", "g6-17", label="مينيونز", title="ولا تبيها\nحفلة مينيونز؟"),
        S("photo", "g1-15", label="هالو كيتي", title="تحب الوردي؟\nهالو كيتي جاهزة لها"),
        S("photo", "g1-14", title="حتى الصحون\nعليها اسمها"),
        S("photo", "g4-7", label="من حفلاتنا", title="حفلة باربي\nفي حديقة البيت", sub="صور حقيقية من شغلنا"),
        S("quote", "g6-23", title="ماشاءالله تبارك الله\nكل شي كان يجنن\nالترتيبات وايد حلوه ودقيقه", credit=CREDIT),
        pkg("g6-21", "الباقة الفضية", "بالثيم اللي تختاره بنتج"),
        S("cta", "g5-23", title="احجزي حفلة\nكيبوب من الموقع", sub="اختاري الثيم والباقة\nوشوفي التفاصيل قبل لا تحجزين"),
        S("final", "g4-0", title="تبين حفلة كيبوب؟", keyword="كيبوب"),
    ],
    "2026-12-05": [  # Bow + Ballerina
        S("hook", "g1-3", title="فيونكات وردي\nفي كل مكان", chips=["حفلة الفيونكة"]),
        S("photo", "g1-4", label="فيونكة", title="كل كرسي\nله فيونكته"),
        S("photo", "g1-5", title="لوحة ترحيب\nباسم البنات"),
        S("photo", "g1-8", title="ستاند بالون رئيسي فخم\nبالفيونكات"),
        S("photo", "g4-2", label="باليرينا", title="لبنتج الباليرينا\nالصغيرة"),
        S("photo", "g1-6", label="من حفلاتنا", title="الحفلة كاملة\nفي حديقة البيت", sub="صور حقيقية من شغلنا"),
        S("quote", "g4-3", title="الترتيب روعه\nو الشغل نظيف\nكل شي كان يجنن", credit=CREDIT),
        pkg("g4-5", "الباقة الذهبية", "تختارين القلعة النطاطة"),
        S("cta", "g4-4", title="حفلة الفيونكة\nتنحجز من الموقع", sub="الباقة والسعر والتفاصيل\nكلها قدامج"),
        S("final", "g4-1", title="تبين حفلة فيونكة؟", keyword="فيونكة"),
    ],
    "2026-12-06": [  # Polo (most-booked theme) + Cars + Minions: boys
        S("hook", "g1-10", crop=(0.0, 0.466, 0.45, 1.0), title="ولدج ما يبي\nوردي؟", chips=["حفلة البولو"]),
        S("photo", "g1-9", crop=(0.05, 0.466, 0.5, 1.0), label="بولو", title="أزرق وأخضر\nوستايل راقي"),
        S("photo", "g1-13", title="الدبدوب بالبولو\nعلى كل طاولة"),
        S("photo", "g4-12", label="سيارات", title="للولد اللي\nيحب السرعة"),
        S("photo", "g4-13", title="الطاولات\nعلى شكل شارع"),
        S("photo", "g1-11", crop=(0.0, 0.25, 0.5, 0.843), label="من حفلاتنا", title="حفلة بولو\nجهزناها في الحديقة", sub="صور حقيقية من شغلنا"),
        S("quote", "g4-16", title="والله ما قصرتوا\nكل شي كان نفس ما نبا\nاستأنسوا اليهال", credit=CREDIT),
        pkg("g4-14", "الباقة البرونزية", "بالثيم اللي يختاره ولدج"),
        S("cta", "g6-12", title="حفلات الأولاد\nتنحجز من الموقع", sub="اختاري الثيم والباقة\nفي دقايق"),
        S("final", "g6-14", title="تبين حفلة بولو؟", keyword="بولو"),
    ],
    "2026-12-07": [  # Winter: Frozen + princesses + Snow White
        S("hook", "g2-2", title="الشتا وصل…\nوالحفلة فروزن", chips=["عطلة الشتا"]),
        S("photo", "g2-1", label="فروزن", title="أزرق وفضي\nمثل الثلج"),
        S("photo", "g2-4", title="آنا وإلسا\nيستقبلون الضيوف"),
        S("photo", "g2-5", title="تفاصيل الثلج\nفي كل زاوية"),
        S("photo", "g3-18", label="أميرات", title="ولا تبيها\nحفلة أميرات؟"),
        S("photo", "g2-0", label="من حفلاتنا", title="حفلة فروزن\nكاملة عند البيت", sub="صور حقيقية من شغلنا"),
        S("quote", "g2-3", title="كل شي كان روعه\nويسوى اكثر من السعر", credit=CREDIT),
        pkg("g5-0", "الباقة الذهبية", "تختارين القلعة النطاطة"),
        S("cta", "g5-2", title="احجزي حفلة الشتا\nمن الموقع", sub="اختاري اليوم والثيم\nوالباقة"),
        S("final", "g5-3", title="تبين حفلة فروزن؟", keyword="فروزن"),
    ],
    "2026-12-08": [  # Mermaid + Stitch
        S("hook", "g2-10", title="حفلة تحت\nالبحر", chips=["حورية البحر"]),
        S("photo", "g2-9", label="حورية", title="لوحة ترحيب\nباسم بنتج"),
        S("photo", "g2-13", title="لمعة البحر\nفي كل تفصيل"),
        S("photo", "g2-16", title="وحورية البحر\nتحضر الحفلة"),
        S("photo", "g6-27", label="ستيتش", title="ولا تبيها\nحفلة ستيتش؟"),
        S("photo", "g2-15", label="من حفلاتنا", title="حفلة حورية\nفي حديقة البيت", sub="صور حقيقية من شغلنا"),
        S("quote", "g2-11", title="مشكورين وماقصرتو\nاستانسو اليهال وايد\nع الفعاليات والاجواء", credit=CREDIT),
        pkg("g2-12", "الباقة الفضية", "بالثيم اللي تختاره بنتج"),
        S("cta", "g6-30", title="حفلة الحورية\nتنحجز من الموقع", sub="الباقة والسعر والتفاصيل\nكلها قدامج"),
        S("final", "g6-26", title="تبين حفلة حورية؟", keyword="حورية"),
    ],
    "2026-12-09": [  # Strawberry + Butterfly + Spa
        S("hook", "g2-7", title="حفلة الفراولة\nلبنتج الحلوة", chips=["أحمر ووردي"]),
        S("photo", "g2-6", label="فراولة", title="لوحة ترحيب\nبالفراولة"),
        S("photo", "g3-1", label="فراشة", title="ولا تبيها\nحفلة فراشات؟"),
        S("photo", "g3-2", title="فراشات وبالونات\nووردي ناعم"),
        S("photo", "g3-0", title="لوحة باسمها\nمن أول خطوة"),
        S("photo", "g2-8", label="من حفلاتنا", title="طاولة طويلة\nلكل صديقاتها", sub="صور حقيقية من شغلنا"),
        S("quote", "g3-4", title="شكرا لانكم كنتو\nجزء من فرحتنا", credit=CREDIT),
        S("package", "g3-9", title="باقة السبا", lines=["حتى 20 طفلة", "4 ساعات دلع", "للبنات اللي يحبون الاهتمام"], sub="التفاصيل كاملة في الستوري الجاي"),
        S("cta", "g3-3", title="احجزي حفلة بنتج\nمن الموقع", sub="اختاري الثيم والباقة\nفي دقايق"),
        S("final", "g3-5", title="تبين حفلة فراشات؟", keyword="فراشة"),
    ],
    "2026-12-10": [  # Winter break at home: Fairy + Unicorn + Jungle + Dinosaur
        S("hook", "g2-19", title="عطلة الشتا…\nوالحفلة في بيتج", chips=["حفلات العطلة"]),
        S("photo", "g2-18", label="جنية", title="حفلة الجنيات\nبألوان الربيع"),
        S("photo", "g3-16", label="يونيكورن", title="يونيكورن\nلبنتج الحالمة"),
        S("photo", "g3-17", title="بالونات ناعمة\nوتفاصيل حلوة"),
        S("photo", "g5-9", label="غابة", title="وللولد\nحفلة الغابة"),
        S("photo", "g2-20", label="من حفلاتنا", title="حفلة الجنيات\nكاملة عند البيت", sub="صور حقيقية من شغلنا"),
        S("quote", "g3-15", title="يعطيج العافية حبيبتي\nالعيد ميلاد كان روعة", credit=CREDIT),
        pkg("g4-17", "الباقة البرونزية", "بالثيم اللي يختارونه"),
        S("cta", "g4-19", title="احجزي حفلة العطلة\nمن الموقع", sub="اختاري اليوم\nاللي يناسبج"),
        S("final", "g2-22", title="تبين حفلة في العطلة؟", keyword="شتا"),
    ],
}
