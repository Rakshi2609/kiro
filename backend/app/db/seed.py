import asyncio
from sqlalchemy import select

from app.db.database import AsyncSessionLocal, init_db
from app.db.models import ConversationThread, Customer, Message, Order, SkuCatalog
from app.db.vectors import deterministic_local_embedding


SEED_CUSTOMERS = [
    {
        "id": "cust_sharma",
        "phone_jid": "910000000001@s.whatsapp.net",
        "name": "Tanush",
        "business_name": "Tanush Kirana & Supermart",
        "city": "Pune",
        "preferred_language": "hinglish",
        "credit_limit": 150000.0,
        "outstanding_balance": 28000.0,
        "status": "active",
    },
    {
        "id": "cust_patil",
        "phone_jid": "910000000002@s.whatsapp.net",
        "name": "Nirvik",
        "business_name": "Nirvik Provision Stores",
        "city": "Nashik",
        "preferred_language": "marathi",
        "credit_limit": 120000.0,
        "outstanding_balance": 15000.0,
        "status": "active",
    },
    {
        "id": "cust_gupta",
        "phone_jid": "910000000005@s.whatsapp.net",
        "name": "Ayushi S",
        "business_name": "Ayushi S Traders",
        "city": "Indore",
        "preferred_language": "hindi",
        "credit_limit": 80000.0,
        "outstanding_balance": 55000.0,  # Only 25,000 remaining -> triggers credit hold on large PO!
        "status": "active",
    },
    {
        "id": "cust_mehta",
        "phone_jid": "910000000003@s.whatsapp.net",
        "name": "Rishabh",
        "business_name": "Rishabh Daily Needs",
        "city": "Ahmedabad",
        "preferred_language": "en",
        "credit_limit": 200000.0,
        "outstanding_balance": 10000.0,
        "status": "active",
    },
    {
        "id": "cust_ayushi_t",
        "phone_jid": "910000000004@s.whatsapp.net",
        "name": "Ayushi T",
        "business_name": "Ayushi T Mart",
        "city": "Mumbai",
        "preferred_language": "hinglish",
        "credit_limit": 150000.0,
        "outstanding_balance": 12000.0,
        "status": "active",
    },
    {
        "id": "cust_somil",
        "phone_jid": "910000000006@s.whatsapp.net",
        "name": "Somil",
        "business_name": "Somil Provision Mart",
        "city": "Jaipur",
        "preferred_language": "hinglish",
        "credit_limit": 150000.0,
        "outstanding_balance": 5000.0,
        "status": "active",
    },
]

SEED_SKUS = [
    {
        "sku_code": "MAG-70G-12",
        "name": "Maggi 2-Min Masala Noodles 70g (12-Pack Box)",
        "category": "Instant Noodles",
        "pack_size": "12 x 70g",
        "unit": "box",
        "unit_price": 168.0,
        "stock_qty": 140,
        "aliases": ["maggi 12 wala box", "maggi 12 pack", "chhota maggi peti", "maggi box 12", "maggi masala 12"],
    },
    {
        "sku_code": "MAG-70G-48",
        "name": "Maggi 2-Min Masala Noodles 70g (48-Pack Master Carton)",
        "category": "Instant Noodles",
        "pack_size": "48 x 70g",
        "unit": "carton",
        "unit_price": 660.0,
        "stock_qty": 45,
        "aliases": ["maggi bada carton", "maggi 48 peti", "maggi master carton"],
    },
    {
        "sku_code": "TATA-SALT-1KG",
        "name": "Tata Salt Iodized 1kg Pack",
        "category": "Staples",
        "pack_size": "1kg",
        "unit": "packet",
        "unit_price": 26.0,
        "stock_qty": 500,
        "aliases": ["tata salt", "tata namak 1kg", "namak packet", "tata salt 1 kilo"],
    },
    {
        "sku_code": "PARLE-G-800G",
        "name": "Parle-G Gold Biscuits 800g Family Pack",
        "category": "Biscuits",
        "pack_size": "800g",
        "unit": "pack",
        "unit_price": 85.0,
        "stock_qty": 220,
        "aliases": ["parle g family pack", "parle-g motha pack", "parle g 800g", "parle biscuit family"],
    },
    {
        "sku_code": "FORTUNE-OIL-1L",
        "name": "Fortune Sunlite Refined Sunflower Oil 1L Pouch",
        "category": "Edible Oil",
        "pack_size": "1L",
        "unit": "pouch",
        "unit_price": 135.0,
        "stock_qty": 180,
        "aliases": ["fortune tel pouch", "fortune oil 1l", "fortune telache pouch", "sunlite oil 1 liter"],
    },
    {
        "sku_code": "FORTUNE-OIL-5L",
        "name": "Fortune Sunlite Refined Sunflower Oil 5L Jar",
        "category": "Edible Oil",
        "pack_size": "5L",
        "unit": "jar",
        "unit_price": 690.0,
        "stock_qty": 60,
        "aliases": ["fortune 5l dabba", "fortune tel can 5 liter"],
    },
    {
        "sku_code": "AASHIRVAAD-5KG",
        "name": "Aashirvaad Shudh Chakki Atta 5kg Bag",
        "category": "Atta & Flour",
        "pack_size": "5kg",
        "unit": "bag",
        "unit_price": 235.0,
        "stock_qty": 90,
        "aliases": ["aashirvaad atta 5kg", "5 kilo atta", "atta 5kg"],
    },
    {
        "sku_code": "AASHIRVAAD-10KG",
        "name": "Aashirvaad Shudh Chakki Atta 10kg Bag",
        "category": "Atta & Flour",
        "pack_size": "10kg",
        "unit": "bag",
        "unit_price": 455.0,
        "stock_qty": 75,
        "aliases": ["aashirvaad atta 10kg", "10 kilo atta", "atta 10kg"],
    },
    {
        "sku_code": "PILLSBURY-5KG",
        "name": "Pillsbury Chakki Fresh Atta 5kg Bag",
        "category": "Atta & Flour",
        "pack_size": "5kg",
        "unit": "bag",
        "unit_price": 225.0,
        "stock_qty": 40,
        "aliases": ["pillsbury atta 5kg", "chakki atta 5kg"],
    },
    {
        "sku_code": "THUMSUP-750ML-12",
        "name": "Thums Up 750ml PET Bottle (12-Pack Case)",
        "category": "Beverages",
        "pack_size": "12 x 750ml",
        "unit": "case",
        "unit_price": 430.0,
        "stock_qty": 65,
        "aliases": ["thums up bottle case", "kala cold drink", "thumsup 750ml"],
    },
    {
        "sku_code": "SPRITE-750ML-12",
        "name": "Sprite 750ml PET Bottle (12-Pack Case)",
        "category": "Beverages",
        "pack_size": "12 x 750ml",
        "unit": "case",
        "unit_price": 430.0,
        "stock_qty": 70,
        "aliases": ["sprite cold drink", "lemon cold drink", "sprite 750ml case"],
    },
    {
        "sku_code": "AMUL-BUTTER-500G",
        "name": "Amul Pasteurised Butter 500g Carton",
        "category": "Dairy",
        "pack_size": "500g",
        "unit": "pack",
        "unit_price": 275.0,
        "stock_qty": 55,
        "aliases": ["amul butter 500", "amul makkhan bada", "butter 500g"],
    },
    {
        "sku_code": "SURF-EXCEL-1KG",
        "name": "Surf Excel Quick Wash Detergent 1kg",
        "category": "Home Care",
        "pack_size": "1kg",
        "unit": "packet",
        "unit_price": 195.0,
        "stock_qty": 110,
        "aliases": ["surf excel 1kg", "kapde dhone ka surf", "surf 1 kilo"],
    },
    {
        "sku_code": "RED-LABEL-250G",
        "name": "Brooke Bond Red Label Tea 250g Pack",
        "category": "Tea & Coffee",
        "pack_size": "250g",
        "unit": "pack",
        "unit_price": 135.0,
        "stock_qty": 130,
        "aliases": ["red label chai patti", "chai patti 250g", "red label 250"],
    },
    {
        "sku_code": "DAWAT-BASMATI-5KG",
        "name": "Daawat Rozana Super Basmati Rice 5kg",
        "category": "Staples",
        "pack_size": "5kg",
        "unit": "bag",
        "unit_price": 410.0,
        "stock_qty": 3,  # Low stock to showcase partial-fill rule!
        "aliases": ["daawat chawal 5kg", "basmati rice 5kg", "chawal 5 kilo"],
    },
    {
        "sku_code": "BRITANNIA-GOODDAY-CASE",
        "name": "Britannia Good Day Cashew Cookies (24-Pack Box)",
        "category": "Biscuits",
        "pack_size": "24 x 100g",
        "unit": "box",
        "unit_price": 460.0,
        "stock_qty": 85,
        "aliases": ["good day box", "good day biscuit peti", "kaju good day"],
    },
    {
        "sku_code": "COLGATE-200G-DOZ",
        "name": "Colgate Strong Teeth 200g (12-Pack Dozen)",
        "category": "Personal Care",
        "pack_size": "12 x 200g",
        "unit": "dozen",
        "unit_price": 1080.0,
        "stock_qty": 40,
        "aliases": ["colgate 200g dozen", "colgate manjan peti", "toothpaste 200g"],
    },
    {
        "sku_code": "DETTOL-SOAP-4PK",
        "name": "Dettol Original Soap 125g (Buy 3 Get 1 Pack)",
        "category": "Personal Care",
        "pack_size": "4 x 125g",
        "unit": "bundle",
        "unit_price": 155.0,
        "stock_qty": 95,
        "aliases": ["dettol sabun bundle", "dettol soap 4 pack"],
    },
]

# 82 additional Indian FMCG wholesale SKUs to bring total catalog to 100 items with prices
_EXTRA_SKU_ROWS: list[tuple[str, str, str, str, str, float, int, list[str]]] = [
    # Instant Noodles & Pasta (8 more -> 10 total)
    ("YIPPEE-70G-12", "Sunfeast YiPPee Magic Masala Noodles 70g (12-Pack)", "Instant Noodles", "12 x 70g", "box", 156.0, 120, ["yippee 12 pack", "yippee masala box", "sunfeast noodles"]),
    ("YIPPEE-70G-48", "Sunfeast YiPPee Magic Masala Noodles 70g (48-Pack Carton)", "Instant Noodles", "48 x 70g", "carton", 615.0, 38, ["yippee bada carton", "yippee 48 peti"]),
    ("MAG-ATTA-72G-12", "Maggi Nutri-Licious Atta Masala Noodles 72.5g (12-Pack)", "Instant Noodles", "12 x 72.5g", "box", 270.0, 65, ["maggi atta noodles", "atta maggi box"]),
    ("TOPRAMEN-70G-12", "Top Ramen Curry Veg Noodles 70g (12-Pack Box)", "Instant Noodles", "12 x 70g", "box", 160.0, 80, ["top ramen box", "top ramen curry"]),
    ("CHINGS-HAKKA-150G", "Ching's Secret Veg Hakka Noodles 150g (12-Pack)", "Instant Noodles", "12 x 150g", "box", 340.0, 75, ["chings hakka noodles", "chowmein packet"]),
    ("KNORR-SOUP-TOMATO", "Knorr Classic Thick Tomato Soup 53g (12-Pack)", "Instant Noodles", "12 x 53g", "box", 620.0, 50, ["knorr tomato soup", "tamatar soup"]),
    ("MAG-PASTA-CHEESE", "Maggi Pazzta Cheese Macaroni 70g (12-Pack)", "Instant Noodles", "12 x 70g", "box", 336.0, 55, ["maggi pasta", "pazzta cheese"]),
    ("MTR-POHA-CUP-12", "MTR 3-Min Khatta Meetha Poha Cup 60g (12-Pack)", "Instant Noodles", "12 x 60g", "box", 390.0, 40, ["mtr poha cup", "instant poha"]),

    # Atta, Rice & Staples (10 more)
    ("TATA-SALT-LITE-1KG", "Tata Salt Lite Low Sodium 1kg Pack", "Staples", "1kg", "packet", 42.0, 160, ["tata salt lite", "bp wala namak"]),
    ("FORTUNE-BESAN-1KG", "Fortune Chana Besan 1kg Pack", "Staples", "1kg", "packet", 112.0, 140, ["fortune besan 1kg", "chana besan"]),
    ("RAJDHANI-BESAN-1KG", "Rajdhani Besan 1kg Pack", "Staples", "1kg", "packet", 108.0, 110, ["rajdhani besan", "besan 1 kilo"]),
    ("FORTUNE-MAIDA-1KG", "Fortune Maida 1kg Pack", "Staples", "1kg", "packet", 52.0, 130, ["fortune maida", "maida 1kg"]),
    ("FORTUNE-SUJI-1KG", "Fortune Sooji / Rava 1kg Pack", "Staples", "1kg", "packet", 58.0, 125, ["fortune suji", "rava 1kg", "sooji packet"]),
    ("INDGATE-BASMATI-5KG", "India Gate Classic Basmati Rice 5kg Bag", "Staples", "5kg", "bag", 685.0, 55, ["india gate chawal 5kg", "india gate basmati"]),
    ("KOHINOOR-BASMATI-5KG", "Kohinoor Super Silver Basmati Rice 5kg Bag", "Staples", "5kg", "bag", 520.0, 48, ["kohinoor rice 5kg", "kohinoor chawal"]),
    ("FORTUNE-POHA-1KG", "Fortune Thick Poha 1kg Pack", "Staples", "1kg", "packet", 64.0, 140, ["fortune poha", "kanda poha 1kg"]),
    ("MADHUR-SUGAR-5KG", "Madhur Pure & Hygienic Sugar 5kg Bag", "Staples", "5kg", "bag", 245.0, 110, ["madhur cheeni 5kg", "madhur sakhar 5kg", "sugar 5kg"]),
    ("TATA-SAMPANN-POHA", "Tata Sampann Thick Poha 500g (10-Pack)", "Staples", "10 x 500g", "box", 390.0, 70, ["tata sampann poha", "poha box"]),

    # Dal & Pulses (10 SKUs)
    ("TATA-TOOR-1KG", "Tata Sampann Unpolished Toor Dal 1kg", "Dal & Pulses", "1kg", "packet", 178.0, 150, ["tata toor dal", "arhar dal 1kg", "tur dal"]),
    ("TATA-MOONG-1KG", "Tata Sampann Yellow Moong Dal 1kg", "Dal & Pulses", "1kg", "packet", 148.0, 135, ["tata moong dal", "pili moong dal 1kg"]),
    ("TATA-CHANA-DAL-1KG", "Tata Sampann Chana Dal 1kg", "Dal & Pulses", "1kg", "packet", 105.0, 160, ["tata chana dal", "chana dal 1kg"]),
    ("TATA-MASOOR-1KG", "Tata Sampann Masoor Dal 1kg", "Dal & Pulses", "1kg", "packet", 122.0, 115, ["masoor dal 1kg", "lal masoor"]),
    ("TATA-URAD-1KG", "Tata Sampann Urad Dal Split 1kg", "Dal & Pulses", "1kg", "packet", 162.0, 95, ["urad dal 1kg", "udad dal"]),
    ("TATA-KABULI-1KG", "Tata Sampann Kabuli Chana 1kg", "Dal & Pulses", "1kg", "packet", 168.0, 85, ["kabuli chana 1kg", "safed chana", "chole 1kg"]),
    ("TATA-RAJMA-1KG", "Tata Sampann Jammu Rajma 1kg", "Dal & Pulses", "1kg", "packet", 172.0, 90, ["rajma 1kg", "tata rajma"]),
    ("FORTUNE-SOYACHUNKS-1KG", "Fortune Soya Chunks 1kg Mega Pack", "Dal & Pulses", "1kg", "packet", 145.0, 100, ["soya chunks 1kg", "soyabean badi", "nutrela"]),
    ("NUTRELA-SOYA-200G", "Nutrela Soya Chunks 200g (12-Pack Box)", "Dal & Pulses", "12 x 200g", "box", 495.0, 60, ["nutrela 200g box", "soya badi box"]),
    ("ORGANIC-MUNGPHALI-1KG", "Raw Peanuts / Shengdana 1kg Pack", "Dal & Pulses", "1kg", "packet", 152.0, 85, ["shengdana 1kg", "moongfali 1kg", "peanuts"]),

    # Edible Oils & Ghee (8 more -> 10 total)
    ("SAFFOLA-GOLD-1L", "Saffola Gold Blended Edible Oil 1L Pouch", "Edible Oil", "1L", "pouch", 172.0, 140, ["saffola gold 1l", "saffola tel pouch"]),
    ("SAFFOLA-GOLD-5L", "Saffola Gold Blended Edible Oil 5L Jar", "Edible Oil", "5L", "jar", 865.0, 48, ["saffola 5l dabba", "saffola jar"]),
    ("DHARA-MUSTARD-1L", "Dhara Kachi Ghani Mustard Oil 1L Bottle", "Edible Oil", "1L", "bottle", 165.0, 120, ["dhara sarso tel 1l", "mustard oil 1l"]),
    ("FORTUNE-MUSTARD-1L", "Fortune Kachi Ghani Mustard Oil 1L Bottle", "Edible Oil", "1L", "bottle", 162.0, 135, ["fortune sarso tel", "fortune rai tel 1l"]),
    ("GEMINI-OIL-1L", "Gemini Refined Sunflower Oil 1L Pouch", "Edible Oil", "1L", "pouch", 132.0, 150, ["gemini tel 1l", "gemini sunflower pouch"]),
    ("AMUL-GHEE-1L", "Amul Pure Cow Ghee 1L Tin/Carton", "Edible Oil", "1L", "tin", 615.0, 55, ["amul ghee 1l", "amul tup 1 liter"]),
    ("GOWARDHAN-GHEE-1L", "Gowardhan Pure Cow Ghee 1L Jar", "Edible Oil", "1L", "jar", 635.0, 45, ["gowardhan ghee 1l", "gowardhan tup"]),
    ("PARACHUTE-COCONUT-500ML", "Parachute 100% Pure Coconut Oil 500ml", "Edible Oil", "500ml", "bottle", 198.0, 95, ["parachute tel 500ml", "khoprel tel"]),

    # Biscuits & Bakery (8 more -> 10 total)
    ("MARIE-GOLD-250G-12", "Britannia Marie Gold 250g (12-Pack Box)", "Biscuits", "12 x 250g", "box", 420.0, 110, ["marie gold box", "britannia marie"]),
    ("OREO-VANILLA-120G-12", "Cadbury Oreo Vanilla 120g (12-Pack Box)", "Biscuits", "12 x 120g", "box", 396.0, 90, ["oreo biscuit box", "oreo vanilla"]),
    ("DARK-FANTASY-CHOCO-12", "Sunfeast Dark Fantasy Choco Fills 75g (12-Pack)", "Biscuits", "12 x 75g", "box", 410.0, 75, ["dark fantasy box", "choco fills"]),
    ("BOURBON-150G-12", "Britannia Bourbon Chocolate Biscuits 150g (12-Pack)", "Biscuits", "12 x 150g", "box", 432.0, 85, ["bourbon box", "cream biscuit"]),
    ("MONACO-200G-12", "Parle Monaco Salted Biscuits 200g (12-Pack)", "Biscuits", "12 x 200g", "box", 348.0, 100, ["monaco biscuit", "namkeen biscuit"]),
    ("KRACKJACK-200G-12", "Parle Krackjack Sweet & Salty 200g (12-Pack)", "Biscuits", "12 x 200g", "box", 348.0, 95, ["krackjack box", "parle krackjack"]),
    ("HIDE-SEEK-100G-12", "Parle Hide & Seek Fab Choco Chip 100g (12-Pack)", "Biscuits", "12 x 100g", "box", 336.0, 80, ["hide and seek box", "choco chip biscuit"]),
    ("BRITANNIA-TOAST-300G", "Britannia Toastea Premium Bake Rusk 300g (10-Pack)", "Biscuits", "10 x 300g", "box", 450.0, 70, ["britannia rusk", "toast packet box"]),

    # Snacks & Namkeen (8 SKUs)
    ("LAYS-CLASSIC-50G-20", "Lay's Classic Salted Chips 50g (20-Pack Box)", "Snacks", "20 x 50g", "box", 360.0, 110, ["lays salted box", "lays chips 20"]),
    ("LAYS-MAGIC-50G-20", "Lay's India's Magic Masala 50g (20-Pack Box)", "Snacks", "20 x 50g", "box", 360.0, 130, ["blue lays box", "lays magic masala"]),
    ("KURKURE-MASALA-75G-20", "Kurkure Masala Munch 75g (20-Pack Box)", "Snacks", "20 x 75g", "box", 360.0, 120, ["kurkure box", "kurkure masala"]),
    ("HALDIRAM-BHUJIA-1KG", "Haldiram's Aloo Bhujia 1kg Family Pack", "Snacks", "1kg", "packet", 235.0, 90, ["haldiram aloo bhujia", "bhujia 1kg"]),
    ("HALDIRAM-KHATTA-1KG", "Haldiram's Khatta Meetha 1kg Pack", "Snacks", "1kg", "packet", 215.0, 85, ["haldiram khatta meetha", "farsan 1kg"]),
    ("BALAJI-WAFERS-BOX", "Balaji Simply Salted Wafers 35g (30-Pack Box)", "Snacks", "30 x 35g", "box", 270.0, 95, ["balaji wafers box", "balaji chips"]),
    ("BIKAJI-BIKANERI-1KG", "Bikaji Bikaneri Bhujia 1kg Pack", "Snacks", "1kg", "packet", 248.0, 75, ["bikaji bhujia 1kg", "bikaneri sev"]),
    ("CADBURY-DAIRYMILK-BOX", "Cadbury Dairy Milk Rs.10 Bar (44-Pack Tray)", "Snacks", "44 x 13g", "box", 396.0, 100, ["dairy milk box", "cadbury 10 wala box"]),

    # Beverages & Juices (8 more -> 10 total)
    ("COCACOLA-750ML-12", "Coca-Cola 750ml PET Bottle (12-Pack Case)", "Beverages", "12 x 750ml", "case", 430.0, 68, ["coca cola case", "coke 750ml"]),
    ("PEPSI-750ML-12", "Pepsi 750ml PET Bottle (12-Pack Case)", "Beverages", "12 x 750ml", "case", 425.0, 60, ["pepsi case", "pepsi 750ml"]),
    ("MAAZA-600ML-24", "Maaza Mango Drink 600ml (24-Pack Case)", "Beverages", "24 x 600ml", "case", 816.0, 52, ["maaza 600ml case", "mango juice case"]),
    ("FROOTI-125ML-40", "Frooti Mango Tetra Pack 125ml (40-Pack Case)", "Beverages", "40 x 125ml", "case", 360.0, 95, ["frooti 10 wala box", "frooti tetra case"]),
    ("REAL-MIXED-1L-12", "Real Fruit Power Mixed Fruit 1L (12-Pack Case)", "Beverages", "12 x 1L", "case", 1296.0, 35, ["real juice 1l case", "mixed fruit juice"]),
    ("TROPICANA-ORANGE-1L-12", "Tropicana 100% Orange Juice 1L (12-Pack)", "Beverages", "12 x 1L", "case", 1380.0, 30, ["tropicana orange case", "orange juice 1l"]),
    ("BISLERI-1L-12", "Bisleri Mineral Water 1L (12-Bottle Case)", "Beverages", "12 x 1L", "case", 185.0, 180, ["bisleri 1l peti", "paani bottle case"]),
    ("STING-250ML-24", "Sting Energy Drink 250ml (24-Bottle Case)", "Beverages", "24 x 250ml", "case", 432.0, 85, ["sting peti", "sting energy drink"]),

    # Dairy & Breakfast (7 more -> 8 total)
    ("AMUL-BUTTER-100G-20", "Amul Pasteurised Butter 100g (20-Pack Box)", "Dairy", "20 x 100g", "box", 1080.0, 65, ["amul butter 100g box", "chhota butter box"]),
    ("AMUL-TAAZA-1L-12", "Amul Taaza Toned Milk 1L Tetra (12-Pack Case)", "Dairy", "12 x 1L", "case", 828.0, 75, ["amul taaza milk case", "doodh tetra case"]),
    ("AMUL-CHEESE-200G-12", "Amul Processed Cheese Cubes 200g (12-Pack)", "Dairy", "12 x 200g", "box", 1416.0, 40, ["amul cheese cubes", "cheese box"]),
    ("AMUL-PANEER-200G-10", "Amul Malai Paneer 200g (10-Pack)", "Dairy", "10 x 200g", "box", 860.0, 42, ["amul paneer box", "malai paneer"]),
    ("KISSAN-JAM-500G-12", "Kissan Mixed Fruit Jam 500g (12-Jar Case)", "Dairy", "12 x 500g", "case", 1920.0, 32, ["kissan jam 500g", "fruit jam"]),
    ("QUAKER-OATS-1KG", "Quaker Oats 1kg Pouch", "Dairy", "1kg", "packet", 182.0, 95, ["quaker oats 1kg", "oats packet"]),
    ("KELLOGGS-CORNFLAKES-875G", "Kellogg's Corn Flakes Original 875g", "Dairy", "875g", "box", 315.0, 60, ["corn flakes", "kelloggs 875g"]),

    # Tea, Coffee & Health Drinks (7 more -> 8 total)
    ("TAJ-MAHAL-250G", "Brooke Bond Taj Mahal Tea 250g Pack", "Tea & Coffee", "250g", "pack", 178.0, 95, ["taj mahal chai", "taj chai patti"]),
    ("TATA-TEA-GOLD-250G", "Tata Tea Gold 250g Pack", "Tea & Coffee", "250g", "pack", 148.0, 125, ["tata tea gold", "tata chai 250g"]),
    ("WAGH-BAKRI-250G", "Wagh Bakri Leaf Tea 250g Pack", "Tea & Coffee", "250g", "pack", 142.0, 110, ["wagh bakri chai", "gujarati chai patti"]),
    ("NESCAFE-CLASSIC-100G", "Nescafe Classic Instant Coffee 100g Jar", "Tea & Coffee", "100g", "jar", 345.0, 70, ["nescafe 100g", "coffee jar"]),
    ("BRU-INSTANT-100G", "Bru Instant Coffee 100g Pouch", "Tea & Coffee", "100g", "packet", 235.0, 85, ["bru coffee 100g", "bru pouch"]),
    ("BOURNVITA-500G", "Cadbury Bournvita Health Drink 500g Jar", "Tea & Coffee", "500g", "jar", 228.0, 75, ["bournvita 500g", "bournvita dabba"]),
    ("HORLICKS-500G", "Horlicks Classic Malt 500g Jar", "Tea & Coffee", "500g", "jar", 252.0, 65, ["horlicks 500g", "horlicks dabba"]),

    # Home Care, Personal Care & Spices (10 more -> 12 total)
    ("ARIEL-MATIC-2KG", "Ariel Matic Front Load Detergent 2kg", "Home Care", "2kg", "packet", 445.0, 60, ["ariel matic 2kg", "ariel powder"]),
    ("TIDE-PLUS-1KG", "Tide Plus Jasmine & Rose Detergent 1kg", "Home Care", "1kg", "packet", 124.0, 140, ["tide 1kg", "tide detergent"]),
    ("VIM-LIQUID-750ML", "Vim Dishwash Gel Lemon 750ml Bottle", "Home Care", "750ml", "bottle", 158.0, 90, ["vim gel 750ml", "bartan liquid"]),
    ("VIM-BAR-200G-24", "Vim Dishwash Bar 200g (24-Pack Box)", "Home Care", "24 x 200g", "box", 456.0, 75, ["vim sabun box", "vim bar peti"]),
    ("HARPIC-1L", "Harpic Power Plus Toilet Cleaner 1L", "Home Care", "1L", "bottle", 185.0, 95, ["harpic 1 liter", "toilet cleaner"]),
    ("LIZOL-2L", "Lizol Disinfectant Surface Cleaner Citrus 2L", "Home Care", "2L", "bottle", 335.0, 70, ["lizol 2 liter", "pocha liquid"]),
    ("GOODKNIGHT-LIQUID-6", "Good Knight Gold Flash Refill (6-Pack Box)", "Home Care", "6 x 45ml", "box", 435.0, 65, ["good knight refill", "machhar liquid"]),
    ("DOVE-SOAP-100G-12", "Dove Cream Beauty Bathing Bar 100g (12-Pack)", "Personal Care", "12 x 100g", "box", 696.0, 60, ["dove soap box", "dove sabun"]),
    ("LIFEBUOY-125G-12", "Lifebuoy Total 10 Soap 125g (12-Pack Box)", "Personal Care", "12 x 125g", "box", 396.0, 100, ["lifebuoy box", "lifebuoy sabun"]),
    ("EVEREST-GARAM-100G", "Everest Garam Masala 100g (10-Pack Box)", "Spices", "10 x 100g", "box", 780.0, 80, ["everest garam masala", "garam masala box"]),
    ("EVEREST-CHILLI-500G", "Everest Tikhalal Chilli Powder 500g", "Spices", "500g", "packet", 245.0, 95, ["everest lal mirch", "mirchi powder 500g"]),
    ("MDH-CHANA-100G", "MDH Chana Masala 100g (10-Pack Box)", "Spices", "10 x 100g", "box", 740.0, 70, ["mdh chana masala", "chole masala"]),
    ("DABUR-HONEY-500G", "Dabur 100% Pure Honey 500g Jar", "Spices", "500g", "jar", 215.0, 75, ["dabur honey 500g", "shahad 500g"]),
    ("COLGATE-MAXFRESH-150G", "Colgate MaxFresh Blue Gel 150g (12-Pack)", "Personal Care", "12 x 150g", "dozen", 1224.0, 45, ["colgate maxfresh box", "colgate gel"]),
    ("CLINIC-PLUS-340ML", "Clinic Plus Strong & Long Shampoo 340ml (12-Pack)", "Personal Care", "12 x 340ml", "case", 2340.0, 35, ["clinic plus shampoo", "shampoo 340ml"]),
    ("KISSAN-KETCHUP-950G", "Kissan Fresh Tomato Ketchup 950g Pouch (12-Pack)", "Spices", "12 x 950g", "case", 1320.0, 42, ["kissan sauce pouch", "tomato ketchup"]),
]

for _code, _name, _cat, _pack, _unit, _price, _stock, _aliases in _EXTRA_SKU_ROWS:
    SEED_SKUS.append(
        {
            "sku_code": _code,
            "name": _name,
            "category": _cat,
            "pack_size": _pack,
            "unit": _unit,
            "unit_price": _price,
            "stock_qty": _stock,
            "aliases": _aliases,
        }
    )


async def _compute_catalog_embeddings() -> list[list[float]]:
    from app.services.sie_client import sie_service

    embed_texts = [
        f"{sku['sku_code']} {sku['name']} {' '.join(sku['aliases'])} {sku['category']}"
        for sku in SEED_SKUS
    ]
    vectors, _, _ = sie_service.encode_batch(embed_texts, is_query=False)
    return vectors


async def seed_catalog_only() -> int:
    """Upserts all SKUs into sku_catalog without touching customers/orders/threads."""
    await init_db()
    vectors = await _compute_catalog_embeddings()
    async with AsyncSessionLocal() as db:
        for sku_data, emb in zip(SEED_SKUS, vectors):
            res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == sku_data["sku_code"]))
            existing_sku = res.scalar_one_or_none()
            cost_p = round(float(sku_data["unit_price"]) * 0.84, 2)
            if not existing_sku:
                db.add(SkuCatalog(**sku_data, cost_price=cost_p, embedding=emb))
            else:
                existing_sku.embedding = emb
                existing_sku.unit_price = sku_data["unit_price"]
                if not existing_sku.cost_price:
                    existing_sku.cost_price = cost_p
        await db.commit()
    return len(SEED_SKUS)


async def seed_database() -> None:
    await init_db()
    vectors = await _compute_catalog_embeddings()
    async with AsyncSessionLocal() as db:
        # Upsert customers
        for cust_data in SEED_CUSTOMERS:
            existing = await db.get(Customer, cust_data["id"])
            if not existing:
                db.add(Customer(**cust_data))

        # Upsert SKUs with precomputed embeddings
        for sku_data, emb in zip(SEED_SKUS, vectors):
            res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == sku_data["sku_code"]))
            existing_sku = res.scalar_one_or_none()
            if not existing_sku:
                cost_p = round(float(sku_data["unit_price"]) * 0.84, 2)
                db.add(SkuCatalog(**sku_data, cost_price=cost_p, embedding=emb))
            else:
                existing_sku.embedding = emb
                if not existing_sku.cost_price:
                    existing_sku.cost_price = round(float(existing_sku.unit_price) * 0.84, 2)

        # Seed one historical open thread for Sharma Kirana so Context Gatekeeper can be tested immediately
        existing_thr = await db.get(ConversationThread, "thr_sharma_open")
        if not existing_thr:
            thr_summary = "Open order discussion for 3 boxes of Maggi 12-Pack Box and 5 packets Tata Salt 1kg awaiting delivery confirmation."
            db.add(
                ConversationThread(
                    id="thr_sharma_open",
                    customer_id="cust_sharma",
                    title="Maggi & Tata Salt Repeat Order",
                    status="awaiting_approval",
                    summary=thr_summary,
                    topic_embedding=deterministic_local_embedding(thr_summary, dim=256),
                )
            )
            db.add(
                Message(
                    id="msg_seed_1",
                    thread_id="thr_sharma_open",
                    direction="inbound",
                    input_format="text",
                    detected_language="hinglish",
                    raw_text="Bhaiya 3 box Maggi 12 wala aur 5 Tata Salt rakh dena subah ke liye",
                    normalized_text="Bhaiya 3 box Maggi 12 wala aur 5 Tata Salt rakh dena subah ke liye",
                    gatekeeper_decision="NEW_CHAT",
                    gatekeeper_confidence=0.96,
                    gatekeeper_reason="Initial order request from Rajesh Sharma.",
                )
            )
            db.add(
                Order(
                    id="ord_seed_1",
                    thread_id="thr_sharma_open",
                    customer_id="cust_sharma",
                    status="pending_approval",
                    total_amount=634.0,
                    structured_json={
                        "items": [
                            {"sku_code": "MAG-70G-12", "name": "Maggi 2-Min Masala Noodles 70g (12-Pack Box)", "qty": 3, "unit": "box", "unit_price": 168.0, "line_total": 504.0, "confidence": 0.94},
                            {"sku_code": "TATA-SALT-1KG", "name": "Tata Salt Iodized 1kg Pack", "qty": 5, "unit": "packet", "unit_price": 26.0, "line_total": 130.0, "confidence": 0.96},
                        ],
                        "delivery_window": "tomorrow morning",
                    },
                    rule_explanation="All items in stock. Order total Rs. 634 within available credit (Rs. 1,22,000 remaining).",
                    guard_status="PASS",
                    guard_reason="Safe B2B confirmation message; pending distributor approval.",
                    draft_reply="Namaste Rajesh ji! Aapke 3 box Maggi (12-Pack) aur 5 packet Tata Salt (Total Rs. 634) ready hain. Dispatch approval ke baad confirm kar rahe hain.",
                )
            )

        await db.commit()
    print(f"Seeded {len(SEED_CUSTOMERS)} customers and {len(SEED_SKUS)} SKUs.")


if __name__ == "__main__":
    asyncio.run(seed_database())
